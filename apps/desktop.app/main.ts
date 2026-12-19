import type { OpenApp } from 'std:system'
import { shortcutsForWindow } from './commands.ts'
import { shortcuts } from './items.ts'
import { $ } from 'std:dom'
import { hideMenu } from './menu.ts'

export default function desktopApp(openApp: OpenApp, record: (enabled?: boolean) => void) {
  const life = new AbortController()
  const { signal } = life
  shortcuts(signal)
  const bar = $('#bar')
  const menu = $('#menu')
  shortcutsForWindow(openApp, signal)
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!bar.contains(e.target as Node) && !menu.contains(e.target as Node)) hideMenu()
    },
    { capture: true, signal },
  )
  window.addEventListener('blur', () => hideMenu(), { signal })
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.defaultPrevented || (e.target as Element).closest?.('dialog')) return
      if (e.key === 'Escape') {
        if (CSS.supports('selector(select:open)') && document.querySelector('select:open')) return
        hideMenu()
        record(false)
      }
    },
    { signal },
  )
  $('#stage').addEventListener(
    'dblclick',
    (e) => {
      if (e.target === $('#stage')) record(false)
    },
    { signal },
  )
  return {
    close() {
      life.abort()
      hideMenu()
    },
  }
}
