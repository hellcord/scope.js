import { useLayoutEffect, useState } from 'preact/hooks'
import { ipcRenderer } from 'std:renderer'
import './output.css'

document.documentElement.lang = 'ru'
export default function Output({ signal }) {
  const [result, setResult] = useState(null)
  useLayoutEffect(() => {
    let updated = false
    const off = ipcRenderer.on('result', (_, next) => {
      updated = true
      setResult(next)
    })
    ipcRenderer.invoke('result').then((initial) => {
      if (!updated && !signal.aborted) setResult(initial)
    })
    return off
  }, [])
  if (!result) return null
  return (
    <>
      <strong>$ {result.command}</strong>
      <pre>{(result.stdout + result.stderr).trimEnd()}</pre>
      <small>
        {result.exitCode === null ? 'Сигнал ' + result.signal : 'Код выхода · ' + result.exitCode}
      </small>
    </>
  )
}
