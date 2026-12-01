import { dialog, shell } from 'electron'
import { createHash } from 'crypto'
import { createReadStream } from 'fs'
import { access } from 'fs/promises'
import { join } from 'path'
import { spawn } from 'child_process'
import type { SelectedImage } from '../shared/types'

const LINKS = {
  imager: 'https://www.raspberrypi.com/software/',
  images: 'https://github.com/jayofelony/pwnagotchi/releases'
}

export async function openSetupLink(key: keyof typeof LINKS): Promise<void> {
  if (!Object.hasOwn(LINKS, key)) throw new Error('Unknown setup link')
  await shell.openExternal(LINKS[key])
}

export async function selectImage(): Promise<SelectedImage | null> {
  const result = await dialog.showOpenDialog({
    title: 'Choose a Pwnagotchi image for checksum verification',
    properties: ['openFile'],
    filters: [{ name: 'Disk image or compressed image', extensions: ['img', 'xz', 'gz', 'zip'] }]
  })
  if (result.canceled) return null
  const path = result.filePaths[0]
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return { path, sha256: hash.digest('hex') }
}

export async function launchImager(): Promise<void> {
  const candidates = process.platform === 'win32'
    ? [join(process.env.ProgramFiles || 'C:\\Program Files', 'Raspberry Pi Imager', 'imager.exe'),
       join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Raspberry Pi Imager', 'imager.exe')]
    : process.platform === 'darwin' ? ['/Applications/Raspberry Pi Imager.app'] : ['/usr/bin/rpi-imager']
  let path: string | undefined
  for (const candidate of candidates) {
    try {
      await access(candidate)
      path = candidate
      break
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
    }
  }
  if (!path) {
    const result = await dialog.showOpenDialog({
      title: 'Locate the installed Raspberry Pi Imager application',
      properties: ['openFile']
    })
    if (result.canceled) return
    path = result.filePaths[0]
  }
  if (process.platform === 'darwin') {
    const error = await shell.openPath(path)
    if (error) throw new Error(error)
    return
  }
  const executable = path
  await new Promise<void>((resolve, reject) => {
    const child = spawn(executable, [], { detached: true, stdio: 'ignore', shell: false })
    child.once('error', reject)
    child.once('spawn', () => { child.unref(); resolve() })
  })
}
