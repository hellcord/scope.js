import entries from 'virtual:scope-programs'
import { catalog, factories } from './catalog.ts'
import { systemProgram } from './package-runtime.ts'
import { ask, approve, details } from 'app:dialogs'
import { openFile, openFolder, saveAs } from 'app:files'
import startDesktop from '../../apps/desktop.app/main.ts'
import dock from '../../apps/dock.app/main.ts'
import panel from '../../apps/panel.app/main.ts'
import { emit } from 'std:events'
import { root } from '../linux/linux-files.ts'
import type { OpenApp } from '../kernel.ts'

for (const [id, main, renderer] of entries) factories[id] = systemProgram(catalog[id], main, renderer)

const services = { dock, panel }
type Service = keyof typeof services

function desktop(open: OpenApp, record: (enabled?: boolean) => void) {
  const shell = startDesktop(open, record)
  const running = new Map<Service, { close(): void }>()
  function start(id: Service) {
    if (running.has(id)) return
    const app = services[id](open, record)
    running.set(id, app)
    emit('started', { id, pwd: root })
  }
  function stop(id: Service) {
    const app = running.get(id)
    if (!app) return
    running.delete(id)
    app.close()
    emit('stopped', id)
  }
  start('panel')
  start('dock')
  return {
    start,
    stop,
    close() {
      for (const id of running.keys()) stop(id)
      shell.close()
    },
  }
}

export const systemServices = {
  dialogs: Object.freeze({ ask, approve, details, openFile, openFolder, saveAs }),
  desktop,
}
