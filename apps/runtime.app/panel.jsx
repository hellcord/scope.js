import { useState } from 'preact/hooks'
import { ipcRenderer } from 'std:renderer'
import { commands } from './commands.js'
import './style.css'

document.documentElement.lang = 'ru'

export default function Panel({ signal }) {
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  async function check(key) {
    if (busy) return
    setBusy(true)
    setStatus('Ожидание результата…')
    try {
      await ipcRenderer.invoke('check', key)
      if (!signal.aborted) setStatus('')
    } catch (error) {
      if (!signal.aborted) setStatus(error.message.replace(/^Error: /, ''))
    } finally {
      if (!signal.aborted) setBusy(false)
    }
  }
  return (
    <>
      <h1>Версии компонентов</h1>
      <p>Выберите команду для запуска в Linux.</p>
      <main aria-busy={busy}>
        {commands.map(({ key, title, file, args }) => (
          <button key={key} disabled={busy} onClick={() => check(key)}>
            {title}
            <code>{[file, ...args].join(' ')}</code>
          </button>
        ))}
      </main>
      <output role="status">{status}</output>
    </>
  )
}
