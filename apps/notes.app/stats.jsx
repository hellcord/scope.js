import { useLayoutEffect, useState } from 'preact/hooks'
import { ipcRenderer } from 'std:renderer'
import './stats.css'

document.documentElement.lang = 'ru'

export default function Stats({ signal }) {
  const [text, setText] = useState('')
  useLayoutEffect(() => {
    let updated = false
    const off = ipcRenderer.on('update', (_, value) => {
      updated = true
      setText(value)
    })
    ipcRenderer.invoke('text').then((value) => {
      if (!updated && !signal.aborted) setText(value)
    })
    return off
  }, [])
  return (
    <dl>
      <dt>Слова</dt>
      <dd>{text.match(/\S+/gu)?.length ?? 0}</dd>
      <dt>Символы</dt>
      <dd>{[...text].length}</dd>
      <dt>Без пробелов</dt>
      <dd>{[...text.replace(/\s/gu, '')].length}</dd>
      <dt>Строки</dt>
      <dd>{text ? text.split('\n').length : 0}</dd>
    </dl>
  )
}
