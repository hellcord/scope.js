import type { WindowProps } from 'std:renderer'
import type { Entry } from './types.ts'
import './style.css'
export default function Details({ params }: WindowProps<Entry>) {
  return (
    <article>
      <strong>{params.path}/manifest.json</strong>
      <pre>{params.text}</pre>
    </article>
  )
}
