import type { StorePlugin } from '../../shared/types'
import { devicePythonCommand } from './devicePython'

const STORE_REQUEST = `
import base64, http.cookiejar, json, sys, urllib.error, urllib.request
from html.parser import HTMLParser
try:
    import tomllib
    with open("/etc/pwnagotchi/config.toml", "rb") as f:
        config = tomllib.load(f)
except ModuleNotFoundError:
    import toml
    with open("/etc/pwnagotchi/config.toml", "r", encoding="utf-8") as f:
        config = toml.load(f)

web = config.get("ui", {}).get("web", {})
port = web.get("port", 8080)
if isinstance(port, bool) or not isinstance(port, int) or not 1 <= port <= 65535:
    raise RuntimeError("Invalid web UI port in device configuration")
base = "http://127.0.0.1:%d/plugins/pwnstore_ui" % port
auth = None
if isinstance(web.get("username"), str) and isinstance(web.get("password"), str):
    auth = "Basic " + base64.b64encode((web["username"] + ":" + web["password"]).encode()).decode()

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect(),
                                   urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
def request(path, data=None, token=None):
    headers = {"Accept": "application/json" if path else "text/html"}
    if auth:
        headers["Authorization"] = auth
    if token:
        headers["X-CSRFToken"] = token
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(base + path, data=data, headers=headers)
    try:
        with opener.open(req, timeout=90) as response:
            body = response.read(2000001)
    except urllib.error.HTTPError as error:
        detail = ""
        try:
            response_body = json.loads(error.read(8192).decode("utf-8"))
            if isinstance(response_body, dict) and isinstance(response_body.get("error"), str):
                detail = ": " + " ".join(response_body["error"].splitlines())[:1000]
        except (ValueError, UnicodeDecodeError):
            pass
        raise RuntimeError("PwnStore returned HTTP %d for %s%s" % (error.code, path or "/", detail))
    except urllib.error.URLError as error:
        raise RuntimeError("Cannot reach PwnStore on the device's loopback web UI: %s" % error.reason)
    if len(body) > 2000000:
        raise RuntimeError("PwnStore response exceeds 2 MB")
    return body.decode("utf-8")

def json_request(path, data=None, token=None):
    try:
        return json.loads(request(path, data, token))
    except json.JSONDecodeError:
        raise RuntimeError("PwnStore returned invalid JSON for " + path)

class TokenParser(HTMLParser):
    token = None
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag.lower() == "meta" and attrs.get("name") == "csrf-token":
            self.token = attrs.get("content")

action = sys.argv[1]
if action == "catalog":
    result = {"plugins": json_request("/api/plugins"), "installed": json_request("/api/installed")}
else:
    name = sys.argv[2]
    parser = TokenParser()
    parser.feed(request(""))
    if not parser.token:
        raise RuntimeError("PwnStore did not provide a CSRF token; no change was made")
    result = json_request("/api/" + action, json.dumps({"plugin": name}).encode(), parser.token)
print(json.dumps(result))
`

export function storeCommand(sudo: string, action: 'catalog' | 'install' | 'uninstall', name?: string): string {
  if (action !== 'catalog' && (typeof name !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(name))) {
    throw new Error('Invalid PwnStore plugin name')
  }
  return devicePythonCommand(sudo, STORE_REQUEST, action === 'catalog' ? [action] : [action, name!])
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseJson(text: string): unknown {
  if (Buffer.byteLength(text) > 2_000_000) throw new Error('PwnStore response exceeds 2 MB')
  try { return JSON.parse(text) }
  catch { throw new Error('PwnStore returned invalid JSON') }
}

export function parseStoreCatalog(text: string): StorePlugin[] {
  const value = parseJson(text)
  if (!object(value) || !Array.isArray(value.plugins) || !Array.isArray(value.installed) ||
      value.plugins.length > 2000 || value.installed.length > 2000 ||
      !value.installed.every((name: unknown) => typeof name === 'string')) {
    throw new Error('Invalid PwnStore catalog response')
  }
  if (!value.plugins.length) throw new Error('PwnStore returned an empty catalog; check device internet access and PwnStore logs')
  const installed: string[] = value.installed
  const seen = new Set<string>()
  return value.plugins.map((entry: unknown) => {
    if (!object(entry) || typeof entry.name !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(entry.name) ||
        seen.has(entry.name) || typeof entry.description !== 'string' || typeof entry.author !== 'string' ||
        typeof entry.category !== 'string' || typeof entry.version !== 'string' || typeof entry.download_url !== 'string') {
      throw new Error('Invalid PwnStore plugin metadata')
    }
    seen.add(entry.name)
    return { name: entry.name, description: entry.description, author: entry.author,
      category: entry.category, version: entry.version, source: entry.download_url, installed: installed.includes(entry.name) }
  })
}

export function parseStoreResult(text: string): void {
  const value = parseJson(text)
  if (!object(value) || typeof value.success !== 'boolean') throw new Error('Invalid PwnStore operation response; outcome is unknown')
  if (!value.success) {
    const detail = typeof value.error === 'string' && value.error.trim() ? `: ${value.error.trim().slice(0, 2000)}` : '; the store did not provide details'
    throw new Error(`PwnStore operation failed${detail}`)
  }
}
