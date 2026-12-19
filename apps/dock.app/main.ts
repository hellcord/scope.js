import './dock.css'
import { render } from 'preact'
import { names, catalog } from 'std:catalog'
import { $ } from 'std:dom'
import { emit, on } from 'std:events'
import { capture, focusWindow, recent, getWindow, current, runningCounts } from 'std:windows'
import { menuAt as popup, hideMenu } from 'app:desktop'
import { pinAction } from './api.ts'
import { dockGestures } from './gestures.ts'
import { renderDock } from './renderer.tsx'
import type { OpenApp } from 'std:system'

export default function dockApp(openApp: OpenApp) {
  const life = new AbortController()
  const { signal } = life
  const dock = $('#dock')
  dock.hidden = false
  const redrawDock = () => {
    renderDock(dock, runningCounts())
    const active = current()
    if (active && dock.classList.contains('crowded'))
      dock
        .querySelector('[data-id="' + active.id + '"]')
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  redrawDock()
  for (const type of ['focus-window', 'programs', 'dock-change', 'settings'])
    on(type, redrawDock, signal)
  window.addEventListener('resize', redrawDock, { signal })
  dockGestures(dock, signal)
  dock.addEventListener(
    'contextmenu',
    (e) => {
      const app = (e.target as Element).closest('button')?.dataset.id
      const list = capture().filter((item) => item.id === app)
      if (app)
        popup(e, [
          ...(list.length > 1
            ? list.map(({ key, minimized }) => {
                const w = getWindow(key)
                const title = w?.app.description?.()
                return [
                  names[app] + (title ? ' — ' + title : ''),
                  () => focusWindow(key),
                  minimized ? 'Minus' : 'PanelsTopLeft',
                ]
              })
            : []),
          ['Открыть', () => emit('open', app), 'Play'],
          ...(catalog[app]?.multiple ? [['Новое окно', () => emit('new-window', app), 'Plus']] : []),
          ['Добавить на рабочий стол', () => emit('pin', { app }), 'Pin'],
          pinAction(app),
          ['Настроить док…', () => emit('dock-settings'), 'SlidersHorizontal'],
          ...((e.target as Element).closest('button')?.classList.contains('running')
            ? [['Завершить', () => emit('control', ['close', recent(app)?.key]), 'X']]
            : []),
        ])
    },
    { signal },
  )
  dock.addEventListener(
    'click',
    (e) => {
      const b = (e.target as Element).closest('button')
      if (b?.dataset.id) openApp(b.dataset.id, !e.shiftKey, e.shiftKey)
    },
    { signal },
  )
  return {
    close() {
      life.abort()
      hideMenu()
      render(null, dock)
      dock.classList.remove('crowded')
      dock.hidden = true
    },
  }
}
