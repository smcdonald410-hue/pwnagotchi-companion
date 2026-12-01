import { shellQuote } from './remoteCommands'

export function devicePythonCommand(sudo: string, code: string, args: string[]): string {
  const script = [
    'set -euo pipefail',
    'command_path=$(command -v pwnagotchi || true)',
    'if [ -z "$command_path" ]; then for candidate in /home/pi/.pwn/bin/pwnagotchi /usr/local/bin/pwnagotchi /usr/bin/pwnagotchi; do if [ -f "$candidate" ]; then command_path=$candidate; break; fi; done; fi',
    '[ -n "$command_path" ] || { echo "Pwnagotchi executable not found; check the device Python environment" >&2; exit 1; }',
    'command_path=$(readlink -f "$command_path")',
    'IFS= read -r first_line < "$command_path"',
    'interpreter=(python3)',
    'if [[ "$first_line" == "#!"*python* ]]; then read -r -a interpreter <<< "${first_line:2}"; fi',
    `exec "\${interpreter[@]}" -c ${shellQuote(code)} ${args.map(shellQuote).join(' ')}`
  ].join('\n')
  return `${sudo}bash -c ${shellQuote(script)}`
}
