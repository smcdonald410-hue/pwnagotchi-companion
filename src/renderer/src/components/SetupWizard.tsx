import { useState } from 'react'
import type { SelectedImage } from '../../../shared/types'

export default function SetupWizard({ onConnect }: { onConnect: () => void }): React.JSX.Element {
  const [step, setStep] = useState(0)
  const [image, setImage] = useState<SelectedImage | null>(null)
  const [verified, setVerified] = useState(false)
  const [driveWarning, setDriveWarning] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const action = async (run: () => Promise<unknown>): Promise<void> => {
    setBusy(true); setError(null)
    try { await run() } catch (err) { setError(err instanceof Error ? err.message : String(err)) }
    finally { setBusy(false) }
  }
  return <div className="wizard">
    <h2>Setup wizard</h2>
    <p className="muted">Existing device? Skip flashing and connect. New card? Follow the guided Imager handoff.</p>
    <button className="btn btn-secondary" onClick={onConnect}>Connect an existing device</button>
    <section className="panel">
      <h3>Step {step + 1} of 3</h3>
      {step === 0 && <>
        <p>Download a Pwnagotchi image compatible with your Pi from its maintainer. Pi Zero W needs a compatible 32-bit image.
          Do not assume the newest image supports your board.</p>
        <button className="btn btn-secondary" onClick={() => action(() => window.api.openSetupLink('images'))}>Open image releases</button>
        <button className="btn btn-secondary" disabled={busy} onClick={() => action(async () => { setImage(await window.api.selectImage()); setVerified(false) })}>Select image & calculate SHA-256</button>
        {image && <><p className="mono wrap">{image.path}</p><p className="mono wrap">SHA-256: {image.sha256}</p>
          <label className="check"><input type="checkbox" checked={verified} onChange={(e) => setVerified(e.target.checked)} />
            I checked compatibility and compared this checksum with the maintainer's trusted checksum.</label></>}
        <button className="btn btn-primary" disabled={!image || !verified || busy} onClick={() => setStep(1)}>Continue to flashing</button>
      </>}
      {step === 1 && <>
        <p>Flashing erases the selected drive. Disconnect unrelated removable drives.
          In Raspberry Pi Imager choose Use Custom, select your verified image, and carefully select the microSD card.
          The Companion never selects or writes a disk.</p>
        <label className="check"><input type="checkbox" checked={driveWarning} onChange={(e) => setDriveWarning(e.target.checked)} />
          I understand that I must verify the target card in Imager before writing.</label>
        <button className="btn btn-secondary" onClick={() => action(() => window.api.openSetupLink('imager'))}>Download Raspberry Pi Imager</button>
        <button className="btn btn-primary" disabled={!driveWarning || busy} onClick={() => action(() => window.api.launchImager())}>Open installed Imager</button>
        <p>After Imager reports a successful write and verification, safely eject the card.</p>
        <button className="btn btn-primary" disabled={!driveWarning || busy} onClick={() => setStep(2)}>Flashing finished; continue</button>
      </>}
      {step === 2 && <>
        <p>Insert the card into the Pi and allow the first boot to finish. Use a data-capable USB cable in the USB port,
          not PWR IN. Check your USB Ethernet adapter, or use a known local-network address.
          The image's own documentation determines its SSH username/password and any PC adapter setup.</p>
        <p>Connect, run diagnostics, make a backup, then customize with reviewed changes.</p>
        <button className="btn btn-primary" onClick={onConnect}>Go to connection setup</button>
      </>}
      {step > 0 && <button className="btn btn-secondary" disabled={busy} onClick={() => setStep(step - 1)}>Back</button>}
    </section>
    {error && <div className="error-box">{error}</div>}
  </div>
}
