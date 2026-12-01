import { Client, type ConnectConfig } from 'ssh2'
import { createHash } from 'crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname } from 'path'
import { open, unlink } from 'fs/promises'
import { pipeline } from 'stream/promises'

export interface ExecResult {
  code: number
  stdout: string
  stderr: string
}

export interface SshClientOptions {
  host: string
  port: number
  username: string
  password: string
  privateKey?: Buffer
  passphrase?: string
  /** Path to the JSON file where trusted host-key fingerprints are stored. */
  knownHostsPath: string
}

/**
 * Thin promise wrapper around ssh2's Client with trust-on-first-use host key
 * verification: the first connection stores the key fingerprint, and any
 * later mismatch fails loudly instead of connecting.
 */
export class SshClient {
  private conn: Client | null = null

  constructor(private readonly options: SshClientOptions) {}

  async connect(): Promise<void> {
    const { host, port, username, password, privateKey, passphrase } = this.options
    await new Promise<void>((resolve, reject) => {
      const conn = new Client()
      let settled = false
      const fail = (err: Error): void => {
        if (!settled) {
          settled = true
          reject(err)
          conn.end()
        }
      }

      conn.on('ready', () => {
        this.conn = conn
        settled = true
        resolve()
      })
      conn.on('error', (err) => fail(friendlyError(err, host)))
      conn.on('close', () => {
        if (this.conn === conn) this.conn = null
        fail(new Error('SSH connection closed'))
      })

      const config: ConnectConfig = {
        host,
        port,
        username,
        ...(privateKey ? { privateKey, passphrase } : { password }),
        readyTimeout: 15000,
        hostVerifier: (key: Buffer) => this.verifyHostKey(key)
      }
      try {
        conn.connect(config)
      } catch (err) {
        fail(err instanceof Error ? err : new Error(String(err)))
      }
    })
  }

  disconnect(): void {
    this.conn?.end()
    this.conn = null
  }

  get connected(): boolean {
    return this.conn !== null
  }

  exec(command: string): Promise<ExecResult> {
    const conn = this.conn
    if (!conn) return Promise.reject(new Error('Not connected to a device'))
    return new Promise((resolve, reject) => {
      conn.exec(command, (err, stream) => {
        if (err) return reject(err)
        let stdout = ''
        let stderr = ''
        stream.on('data', (data: Buffer) => (stdout += data.toString('utf8')))
        stream.stderr.on('data', (data: Buffer) => (stderr += data.toString('utf8')))
        const timer = setTimeout(() => {
          stream.close()
          reject(new Error('Remote command timed out after 120 seconds'))
        }, 120000)
        stream.on('close', (code: number | null) => {
          clearTimeout(timer)
          if (code === null || code === undefined) reject(new Error('Remote command closed without an exit status'))
          else resolve({ code, stdout, stderr })
        })
        stream.on('error', (error: Error) => { clearTimeout(timer); reject(error) })
      })
    })
  }

  /** Run a command and throw with stderr context if it exits non-zero. */
  async run(command: string): Promise<string> {
    const result = await this.exec(command)
    if (result.code !== 0) {
      throw new Error(`Command failed (${command}): ${result.stderr.trim() || result.stdout.trim()}`)
    }
    return result.stdout
  }

  /** Write file contents via SFTP (to a path the user can write, e.g. /tmp). */
  writeFile(remotePath: string, contents: string): Promise<void> {
    const conn = this.conn
    if (!conn) return Promise.reject(new Error('Not connected to a device'))
    return new Promise((resolve, reject) => {
      conn.sftp((err, sftp) => {
        if (err) return reject(err)
        sftp.writeFile(remotePath, Buffer.from(contents, 'utf8'), { mode: 0o600, flag: 'wx' }, (writeErr) => {
          sftp.end()
          if (writeErr) reject(writeErr)
          else resolve()
        })
      })
    })
  }

  async downloadFile(remotePath: string, localPath: string): Promise<void> {
    const conn = this.conn
    if (!conn) throw new Error('Not connected to a device')
    const sftp = await new Promise<import('ssh2').SFTPWrapper>((resolve, reject) => {
      conn.sftp((err, wrapper) => err ? reject(err) : resolve(wrapper))
    })
    try {
      const file = await open(localPath, 'wx', 0o600)
      try {
        await pipeline(sftp.createReadStream(remotePath), file.createWriteStream())
      } catch (error) {
        await file.close()
        try { await unlink(localPath) }
        catch (cleanupError) { throw new AggregateError([error, cleanupError], `Download failed and the partial file could not be removed: ${localPath}`) }
        throw error
      }
      await file.close()
    } finally {
      sftp.end()
    }
  }

  private verifyHostKey(key: Buffer): boolean {
    const fingerprint = createHash('sha256').update(key).digest('base64')
    const hostId = `${this.options.host}:${this.options.port}`
    const known = this.loadKnownHosts()
    const stored = known[hostId]
    if (stored === undefined) {
      known[hostId] = fingerprint
      this.saveKnownHosts(known)
      return true
    }
    return stored === fingerprint
  }

  private loadKnownHosts(): Record<string, string> {
    try {
      if (existsSync(this.options.knownHostsPath)) {
        return JSON.parse(readFileSync(this.options.knownHostsPath, 'utf8'))
      }
    } catch {
      // Corrupt file: treat as empty; it will be rewritten on next trust.
    }
    return {}
  }

  private saveKnownHosts(known: Record<string, string>): void {
    mkdirSync(dirname(this.options.knownHostsPath), { recursive: true })
    writeFileSync(this.options.knownHostsPath, JSON.stringify(known, null, 2))
  }
}

function friendlyError(err: Error & { level?: string }, host: string): Error {
  const msg = err.message ?? ''
  if (msg.includes('Host verification failed') || msg.includes('verification')) {
    return new Error(
      `Host key for ${host} changed since the last connection. ` +
        'If the device was reflashed this is expected — remove it from known hosts and retry.'
    )
  }
  if (err.level === 'client-authentication' || /authentication/i.test(msg)) {
    return new Error('Authentication failed — check the username and password or SSH key.')
  }
  if (/ECONNREFUSED/.test(msg)) {
    return new Error(`${host} refused the connection on the SSH port. Is SSH enabled?`)
  }
  if (/EHOSTUNREACH|ETIMEDOUT|Timed out/i.test(msg)) {
    return new Error(`Could not reach ${host}. Check the connection and IP address.`)
  }
  return err
}
