import { useEffect, useState } from 'react'

export default function ComputerClock(): React.JSX.Element {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const update = (): void => setNow(new Date())
    const timer = setInterval(update, 1000)
    window.addEventListener('focus', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', update)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])

  return <div className="computer-clock small">
    <div className="muted">Computer local time</div>
    <time dateTime={now.toISOString()}>{now.toLocaleString()}</time>
  </div>
}
