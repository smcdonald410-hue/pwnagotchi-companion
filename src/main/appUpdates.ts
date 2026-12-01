const RELEASES_URL = 'https://github.com/smcdonald410-hue/pwnagotchi-companion/releases'
export const APP_RELEASE_API = 'https://api.github.com/repos/smcdonald410-hue/pwnagotchi-companion/releases/latest'

function versionParts(version: string): number[] {
  const match = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(version)
  if (!match) throw new Error(`Unsupported app release version: ${version}`)
  const parts = match.slice(1).map(Number)
  if (!parts.every(Number.isSafeInteger)) throw new Error(`Unsupported app release version: ${version}`)
  return parts
}

export function newerAppRelease(value: unknown, currentVersion: string): { version: string; url: string } | null {
  const current = versionParts(currentVersion)
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Invalid app release metadata')
  if (!('tag_name' in value) || typeof value.tag_name !== 'string' ||
      !('draft' in value) || value.draft !== false || !('prerelease' in value) || value.prerelease !== false) {
    throw new Error('Invalid stable app release metadata')
  }
  const latest = versionParts(value.tag_name)
  for (let index = 0; index < latest.length; index++) {
    if (latest[index] > current[index]) {
      return { version: latest.join('.'), url: `${RELEASES_URL}/tag/${value.tag_name}` }
    }
    if (latest[index] < current[index]) return null
  }
  return null
}

export async function checkAppUpdate(currentVersion: string): Promise<{ version: string; url: string } | null> {
  versionParts(currentVersion)
  const response = await fetch(APP_RELEASE_API, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Pwnagotchi-Companion' },
    signal: AbortSignal.timeout(20000),
    redirect: 'error'
  })
  if (response.status === 404) throw new Error('GitHub repository or stable app release not found')
  if (!response.ok) throw new Error(`GitHub app update check failed (${response.status})`)
  if (!response.body) throw new Error('GitHub returned an empty app release response')
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.byteLength
    if (size > 1_000_000) throw new Error('App release response exceeds 1 MB')
    chunks.push(chunk)
  }
  let value: unknown
  try { value = JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch { throw new Error('Invalid JSON in app release response') }
  return newerAppRelease(value, currentVersion)
}
