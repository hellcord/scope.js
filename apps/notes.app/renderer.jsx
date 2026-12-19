import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { ipcRenderer, load, onCommand, save } from 'std:renderer'
import './style.css'

document.documentElement.lang = 'ru'

export default function Notes({ signal }) {
  const field = useRef(null)
  const revision = useRef(0)
  const [text, setText] = useState(() => load() ?? '')
  const [status, setStatus] = useState('')

  useLayoutEffect(() => {
    void ipcRenderer.invoke('changed', text)
    return onCommand((command) => {
      const input = field.current
      input.focus()
      if (command === 'select') input.select()
      if (command === 'date') {
        input.setRangeText(
          new Date().toLocaleDateString('ru-RU'),
          input.selectionStart,
          input.selectionEnd,
          'end',
        )
        input.dispatchEvent(new Event('input'))
      }
    })
  }, [])

  async function update(event) {
    const value = event.currentTarget.value
    const current = ++revision.current
    setText(value)
    void ipcRenderer.invoke('changed', value)
    setStatus('Сохранение…')
    try {
      await save(value)
      if (!signal.aborted && current === revision.current) setStatus('Сохранено')
    } catch {
      if (!signal.aborted && current === revision.current) setStatus('Не удалось сохранить')
    }
  }

  return (
    <>
      <textarea
        ref={field}
        value={text}
        onInput={update}
        aria-label="Текст заметки"
        placeholder="Напишите что-нибудь…"
      />
      <footer>
        <button type="button" title="Статистика текста" onClick={() => ipcRenderer.invoke('stats')}>
          <span>Символов · {[...text].length}</span> ↗
        </button>
        <output>{status}</output>
      </footer>
    </>
  )
}
