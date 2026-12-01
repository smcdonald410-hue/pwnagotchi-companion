import { EventEmitter } from 'events'
import { mkdtemp, readFile, readdir, rmdir, unlink } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { Readable } from 'stream'
import { describe, expect, it, vi } from 'vitest'
import { SshClient } from '../src/main/device/ssh/SshClient'

const connect = vi.hoisted(() => vi.fn())
const sftp = vi.hoisted(() => vi.fn())
vi.mock('ssh2', () => ({
  Client: class extends EventEmitter {
    connect(config: unknown): void { connect(config); queueMicrotask(() => this.emit('ready')) }
    sftp = sftp
    end(): void {}
  }
}))

describe('SSH authentication routing', () => {
  it('routes a private key and passphrase without falling back to a password', async () => {
    const key = Buffer.from('test-only-key')
    const client = new SshClient({
      host: 'test-device', port: 22, username: 'pi', password: 'unused-test-password',
      privateKey: key, passphrase: 'test-only-passphrase', knownHostsPath: 'unused'
    })

    await client.connect()
    expect(connect.mock.lastCall?.[0]).toMatchObject({ privateKey: key, passphrase: 'test-only-passphrase' })
    expect(connect.mock.lastCall?.[0]).not.toHaveProperty('password')
    client.disconnect()
  })

  describe('SFTP capture downloads', () => {
    it('streams bytes, refuses overwrites, and removes partial downloads', async () => {
      const directory = await mkdtemp(join(tmpdir(), 'companion-test-'))
      const localPath = join(directory, 'capture.pcap')
      const end = vi.fn()
      const read = vi.fn(() => Readable.from([Buffer.from('capture bytes')]))
      sftp.mockImplementation((callback: (error: null, wrapper: unknown) => void) =>
        callback(null, { createReadStream: read, end }))
      const client = new SshClient({ host: 'test', port: 22, username: 'pi', password: '', knownHostsPath: 'unused' })
      try {
        await client.connect()
        await client.downloadFile('/tmp/capture', localPath)
        expect(await readFile(localPath, 'utf8')).toBe('capture bytes')
        await expect(client.downloadFile('/tmp/capture', localPath)).rejects.toThrow()
        expect(await readFile(localPath, 'utf8')).toBe('capture bytes')
        await unlink(localPath)
        read.mockImplementationOnce(() => new Readable({
          read() { this.destroy(new Error('transfer interrupted')) }
        }))
        await expect(client.downloadFile('/tmp/capture', localPath)).rejects.toThrow('transfer interrupted')
        expect(await readdir(directory)).toEqual([])
        expect(end).toHaveBeenCalledTimes(3)
      } finally {
        client.disconnect()
        for (const name of await readdir(directory)) await unlink(join(directory, name))
        await rmdir(directory)
      }
    })
  })

  it('routes password authentication when no key is selected', async () => {
    const client = new SshClient({ host: 'test-device', port: 22, username: 'pi', password: 'test-only-password', knownHostsPath: 'unused' })
    await client.connect()
    expect(connect.mock.lastCall?.[0]).toMatchObject({ password: 'test-only-password' })
    expect(connect.mock.lastCall?.[0]).not.toHaveProperty('privateKey')
    client.disconnect()
  })
})
