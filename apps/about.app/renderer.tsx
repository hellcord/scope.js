import type { WindowProps } from 'std:renderer'
import type { IconNode } from 'lucide'
import './about.css'
import { useState, useLayoutEffect } from 'preact/hooks'
import { Button } from 'std:ui'

export default function About({
  ipcRenderer,
  params,
}: WindowProps<{
  version: string
  links: Record<string, string>
  FileText: IconNode
  CodeXml: IconNode
  message: string
}>) {
  const { version, links, FileText, CodeXml } = params
  const link = (name: string) => ({
    class: 'credit',
    href: links[name],
    target: '_blank',
    rel: 'noopener noreferrer',
    onClick(event: MouseEvent) {
      event.preventDefault()
      ipcRenderer.invoke(name)
    },
  })
  const [message, setMessage] = useState(params.message)
  useLayoutEffect(
    () => ipcRenderer.on('status', (_, message: string) => setMessage(message)),
    [ipcRenderer],
  )
  return (
    <article class="about-content">
      <svg
        width="56"
        height="56"
        aria-hidden="true"
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 32 32"
        fill="none"
        stroke="#f4f3ff"
        stroke-width="3.1"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M10 6H5v7m0 6v7h5m12-20h5v7m0 6v7h-5" />
        <path d="m19 9-6 14" stroke="#c5afff" />
      </svg>
      <h2>
        Scope.js <small>v{version}</small>
      </h2>
      <p>Рабочий стол для записи уроков и экспериментов с кодом.</p>
      <p>Linux, Bash, Node.js и Bun работают в браузере. После первой загрузки образ доступен офлайн.</p>
      <a {...link('unkernel')}>unkernel</a> · <a {...link('licenses')}>Лицензии</a>
      <small role="status">{message}</small>
      <Button action="help" label="Справка" icon={FileText} onClick={() => ipcRenderer.invoke('help')}>
        Справка
      </Button>
      <Button
        action="sources"
        label="Исходники"
        icon={CodeXml}
        onClick={() => ipcRenderer.invoke('sources')}
      >
        Исходники
      </Button>
    </article>
  )
}
