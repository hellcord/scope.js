import { hideMenu, installDrops, windowUI } from 'app:desktop'
import { open as openEditor } from 'app:editor'
import { playerFor } from './filesystem/file-types.ts'
import { fileURL } from './shared/resources.ts'
import { systemServices } from './runtime/index.ts'
import { ask } from 'app:dialogs'
import { disk, canonical, root, projectPath } from './filesystem/disk.ts'
import { programs, installProgram, removeProgram } from './runtime/packages.ts'
import { catalog } from './runtime/catalog.ts'
import { forgetPin } from 'app:dock'
import {
  getWindow,
  initializeWindows,
  openApp,
  capture,
  manage,
  restore,
  instance,
  hideAll,
  focusWindow,
} from './desktop/windows.ts'
import { on, emit } from 'std:events'
import { read, save } from 'std:storage'
import { notify } from 'app:panel'
import { apply, prefs, preferences } from 'app:settings'
import { active, files, download, allFolders, change, add, valid } from './filesystem/workspace.ts'
import { listProcesses } from './linux/processes.ts'

import type { OpenRequest, LaunchRequest } from 'std:events'
import type { CoreApps } from './desktop/controllers.ts'
import type { AppController, SavedWindow } from './desktop/windows.ts'
let desktop: ReturnType<typeof systemServices.desktop> | null = null
const recovery = document.createElement('button')
recovery.id = 'recover'
recovery.textContent = 'Запустить рабочий стол'
recovery.hidden = true
recovery.onclick = () => open('desktop')
document.body.append(recovery)

const leaveRecording = document.createElement('button')
leaveRecording.id = 'leave-recording'
leaveRecording.textContent = 'Завершить показ'
leaveRecording.onclick = () => {
  cancel()
  record(false)
}
document.body.append(leaveRecording)

function record(enabled?: boolean) {
  document.body.classList.toggle('record', enabled ?? !document.body.classList.contains('record'))
  hideMenu()
}
function open<K extends keyof CoreApps>(
  id: K,
  toggle?: false,
  spawn?: boolean,
  pwd?: string,
): CoreApps[K]
function open(id: string, toggle?: boolean, spawn?: boolean, pwd?: string): AppController | undefined
function open(id: string, toggle = false, spawn = false, pwd?: string): unknown {
  if (id === 'panel' || id === 'dock') {
    if (!desktop) open('desktop')
    desktop?.start(id)
    return
  }
  if (!Object.hasOwn(catalog, id)) return
  if (!catalog[id].shell) return openApp(id, toggle, { spawn, pwd })
  if (desktop) {
    hideAll()
    return
  }
  recovery.hidden = true
  desktop = systemServices.desktop(open, record)
  emit('started', { id: 'desktop', pwd: root })
}
function quitInstance(id: string) {
  const controller = getWindow(id)?.app
  if (controller?.quit) return controller.quit()
  return stop(id)
}
function stop(id: string) {
  if (id === 'panel' || id === 'dock') return desktop?.stop(id)
  if (id !== 'desktop') return manage('close', id)
  if (!desktop) return
  desktop.close()
  desktop = null
  emit('stopped', 'desktop')
  record(false)
  recovery.hidden = false
}
function filePath(value: string) {
  value = value.replace(/^~(?=\/|$)/, root)
  return canonical(value.startsWith('/') ? value : root + '/' + value)
}
function openFile({ path, app = playerFor(path) || 'editor', spawn = false, pwd, range }: OpenRequest) {
  const full = filePath(path)
  const key = projectPath(full)
  if (app === 'music' || app === 'video' || app === 'ast')
    return open(app, false, spawn, pwd).openFile(full)
  if (app === 'browser' && key !== null) return open('browser', false, spawn, pwd).navigate(fileURL(key))
  if (app === 'editor')
    return openEditor(full, { spawn, pwd, range }).catch((error) => notify(error.message))
  notify('Не удалось открыть файл · ' + path)
}
async function launch({ id, value, spawn = false, pwd }: LaunchRequest) {
  if (value && ['ast', 'music', 'video'].includes(id)) return openFile({ app: id, path: value, pwd })
  if (value && id === 'files') return open('files', false, spawn, pwd).go(value)
  if (value && id === 'editor') {
    if (value.startsWith('/')) value = canonical(value)
    if (value.startsWith('/') && projectPath(value) === null)
      return openFile({ app: id, path: value, spawn, pwd })
    return open('editor', false, spawn, pwd).openPath(value)
  }
  if (value && id === 'browser') return open('browser', false, spawn, pwd).navigate(value)
  return open(id, false, spawn, pwd)
}
export type Scene = {
  name: string
  windows: SavedWindow[]
  path?: string
  root?: string
  url?: string
  prefs: Partial<typeof prefs>
}
const scenes = (): Scene[] => read('scenes', [])
let current = -1,
  timer: number | undefined
async function storeScene(index = scenes().length) {
  const items = scenes()
  if (items.length >= 9 && index === items.length) return notify('Замените одну из девяти сцен')
  const name = await ask('Название сцены', items[index]?.name || 'Сцена ' + (index + 1), {
    accept: items[index] ? 'Перезаписать' : 'Сохранить',
    message: items[index] ? 'Содержимое сцены заменится текущими окнами и оформлением.' : '',
    symbol: 'Film',
  })
  if (!name) return
  items[index] = {
    name,
    windows: capture(true).filter((w) => w.id !== 'scenes' && !w.minimized),
    path: active,
    root: read('root', ''),
    url: instance('browser')?.address?.(),
    prefs: { ...prefs },
  }
  save('scenes', items)
  current = index
  emit('scenes', current)
}
function scene(number: string | number) {
  const item = scenes()[Number(number) - 1]
  if (!item) return false
  current = Number(number) - 1
  Object.assign(prefs, preferences(item.prefs, prefs))
  apply()
  restore(item.windows, true)
  const editor = instance('editor')
  if (editor && item.windows.some((w) => w.id === 'editor' && !w.state)) {
    editor.openPath?.(item.root || '.')
    if (item.path && files.has(item.path)) editor.edit?.(item.path, false)
  }
  const browser = instance('browser')
  if (
    browser &&
    item.url &&
    browser.address?.() !== item.url &&
    item.windows.some((w) => w.id === 'browser' && !w.state)
  )
    browser.show?.(item.url)
  emit('scenes', current)
  return true
}
function cancel() {
  clearTimeout(timer)
  timer = undefined
}
function play(seconds = 5) {
  cancel()
  const count = scenes().length
  if (!count) return notify('Сначала сохраните сцену')
  record(true)
  let n = 1
  function next() {
    if (!scene(n++)) return cancel()
    if (n <= count) timer = setTimeout(next, Math.max(1, Number(seconds) || 5) * 1000)
    else cancel()
  }
  next()
}
function control(cmd: string, arg?: string | number | boolean) {
  const key = typeof arg === 'string' ? arg : undefined
  switch (cmd) {
    case 'record':
      return record(arg == null ? undefined : arg === true || arg === 'on')
    case 'scene':
      cancel()
      return scene(Number(arg))
    case 'play':
      return play(arg == null ? undefined : Number(arg))
    case 'next':
    case 'prev': {
      cancel()
      const n = scenes().length
      if (n && current < 0) return scene(cmd === 'next' ? 1 : n)
      if (n) return scene(((current + (cmd === 'next' ? 1 : -1) + n) % n) + 1)
      return notify('Сначала сохраните сцену')
    }
    case 'left':
    case 'right':
    case 'restore':
    case 'min':
    case 'max':
      return manage(cmd, key)
    case 'close':
      return key ? stop(key) : manage('close')
    case 'focus':
      return key && (focusWindow(key) || open(key))
    case 'new':
      return key && open(key, false, true)
    case 'open':
      return key && open(key)
  }
}
export type OpenApp = typeof open
export function start() {
  initializeWindows(windowUI)
  installDrops(open)
  on('dock-settings', () => open('settings')?.section?.('dock'))
  on('unpin-app', forgetPin)
  apply()
  on('notice', notify)
  on('open', (id) => open(id))
  on('new-window', (id) => open(id, false, true))
  on('terminated', quitInstance)
  on('control', (args) => control(args[0], args[1]))
  on('scene-deleted', (index) => {
    cancel()
    if (index === current) current = -1
    else if (index < current) current--
    emit('scenes', current)
  })
  on('scene-moved', ([from, to]) => {
    cancel()
    if (current === from) current = to
    else if (current === to) current = from
    emit('scenes', current)
  })
  on('scene-selection', () => emit('scenes', current))
  on('save-scene', (i) => storeScene(i ?? undefined))
  on('launch', launch)
  on('open-file', openFile)
  on('preview-file', (path) =>
    open('files')
      .previewFile(path)
      .catch((e) => notify(e.message)),
  )
  on('edit', (path) => (files.has(path) ? open('editor').edit(path) : notify('Файл не найден')))
  on('terminal-directory', (path) => {
    open('terminal', false, true).startAt(canonical(path))
  })
  on('new-directory', (path) => open('files', false, true).go(path))
  on('open-directory', (path) => open('files').go(path))
  on('folder', (path) => open('editor').openPath(path))
  on('select', ({ path, ...range }) => openFile({ path, range, app: 'editor' }))
  on('save', () => active && download(active))
  on('run', () => open('editor').run())
  let output: CoreApps['terminal'] | null = null
  on('stopped', (key) => {
    if (output?.key === key) output = null
  })
  on('node', (path) => {
    if (!valid(path) || !files.has(path)) return notify('Файл недоступен · ' + path)
    if (output?.reusable) focusWindow(output.key)
    else output = open('terminal', false, true)
    output?.run(path)
  })
  on('preview', (path) => open('browser').preview(path))
  on('browse', (url) => open('browser').navigate(url))
  on('ast', (path) => (path ? openFile({ path, app: 'ast' }) : open('ast')))
  on('video-key', (code) => {
    if (code === 'Escape') {
      cancel()
      record(false)
    }
    if (code === 'F8') {
      cancel()
      record()
    }
    if (/^Digit[1-9]$/.test(code)) control('scene', code.slice(-1))
    if (['BracketLeft', 'BracketRight'].includes(code))
      control(code === 'BracketRight' ? 'next' : 'prev')
  })
  window.addEventListener(
    'keydown',
    (e) => {
      if ((e.target as Element).closest?.('dialog, #menu:not([hidden])')) return
      if (e.key === 'Escape') {
        if (CSS.supports('selector(select:open)') && document.querySelector('select:open')) return
        if ((e.target as Element).closest?.('.tree-create')) return
        cancel()
        record(false)
        return
      }
      if (e.code === 'F8') {
        cancel()
        record()
      } else if (e.altKey && /^Digit[1-9]$/.test(e.code)) control('scene', e.code.slice(-1))
      else if (e.altKey && ['BracketRight', 'BracketLeft'].includes(e.code))
        control(e.code === 'BracketRight' ? 'next' : 'prev')
      else if (e.altKey && e.code === 'KeyD') {
        if (!desktop) open('desktop')
        else hideAll()
      } else return
      e.preventDefault()
    },
    true,
  )
  const session = read<SavedWindow[]>('session', [])
  open('desktop')
  restore(session)
  window.scope = createScopeAPI()
  window.dispatchEvent(new Event('scope-ready'))
}

export type ScopeAPI = ReturnType<typeof createScopeAPI>
function createScopeAPI() {
  return Object.freeze({
    disk,
    dialogs: systemServices.dialogs,
    packages: Object.freeze({ list: programs, install: installProgram, remove: removeProgram }),
    fs: Object.freeze({
      list: () => [...allFolders(), ...files.keys()],
      read: (path: string) => files.get(path),
      write(path: string, text: string) {
        if (typeof text !== 'string' || typeof path !== 'string' || !valid(path))
          throw Error('Неверный путь или содержимое')
        if (!files.has(path)) return add(path, text)
        change(path, text, 'api')
        return true
      },
    }),
    openFile: (path: string, app?: string) => openFile({ path, app }),
    open: (id: string, value?: string) => launch({ id, value, spawn: !value }),
    spawn: (id: string, value?: string) => launch({ id, value, spawn: true }),
    focus: focusWindow,
    close: stop,
    windows: capture,
    ps: listProcesses,
    kill(task: string | number) {
      const proc = listProcesses().find((p) => p.task === task || p.id === task)
      if (!proc) return false
      quitInstance(proc.id)
      return true
    },
    command: control,
    scenes: () => scenes().map((s) => s.name),
    scene: (n: number) => control('scene', n),
    record,
    play,
    stop: () => {
      cancel()
      record(false)
    },
  })
}
