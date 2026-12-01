# Pwnagotchi Companion

A desktop application for setting up and managing Pwnagotchi devices over SSH,
with a simulator for trying the interface without a device.

## Development

Install dependencies with `npm ci`, then run `npm run dev`. Use
`npm run typecheck`, `npm test`, and `npm run build` to validate changes.
See [USAGE.txt](USAGE.txt) for platform packaging, security notes, and
instructions for publishing releases.

## App updates

Packaged apps check the latest stable GitHub Release at startup and offer to
open its release page when a newer version is available. Updates are not
downloaded or installed automatically. Release installers are unsigned unless
the publisher separately configures signing.
