import { wallpaperFromDisk } from 'app:settings'
import { playerFor } from 'std:media'
import { topLevel, transferInto, openArchive } from 'app:files'
import { readOnly } from 'std:lessons'
import { disk, root, desktop, pathOf, projectPath, protectedPath } from 'std:disk'
import { type AppController, type ShellWindow, getWindow, focusWindow } from 'std:windows'
import { fileURL } from 'std:resources'
import { open as openEditor } from 'app:editor'
import { files, importProject, valid } from 'std:workspace'
import { emit } from 'std:events'
import { notify } from 'app:panel'

type Row = { path: string; file?: File }
type DragSource = { path: string; paths: string[]; editor?: string; directory: boolean }
type Open = (id: string) => AppController | undefined
type Target = ShellWindow | null | undefined
async function walk(entry: FileSystemEntry, path: string, rows: Row[]) {
  if (entry.isFile) {
    const file = await new Promise<File>((ok, fail) => (entry as FileSystemFileEntry).file(ok, fail))
    rows.push({ path, file })
    return
  }
  rows.push({ path })
  const reader = (entry as FileSystemDirectoryEntry).createReader()
  while (true) {
    const batch = await new Promise<FileSystemEntry[]>((ok, fail) => reader.readEntries(ok, fail))
    if (!batch.length) return
    for (const child of batch) {
      await walk(child, path + '/' + child.name, rows)
    }
  }
}
// DataTransfer is readable only during the drop event. Capture all handles
// synchronously before beginning the first asynchronous directory traversal.
function capture(transfer: DataTransfer) {
  const handles = Array.from(transfer.items || [])
    .filter((i) => i.kind === 'file')
    .map((i) => i.webkitGetAsEntry?.() || i.getAsFile())
    .filter((item) => item !== null)
  return handles.length ? handles : Array.from(transfer.files)
}
function unused(name: string, used: Set<string>) {
  const dot = name.lastIndexOf('.') > name.lastIndexOf('/') ? name.lastIndexOf('.') : -1
  const base = dot > 0 ? name.slice(0, dot) : name,
    ext = name.slice(base.length)
  let result = name
  for (let n = 2; used.has(result); n++) result = base + '-' + n + ext
  used.add(result)
  return result
}
async function copy(rows: Row[], dir: string) {
  const names = new Set((await disk.list(dir)).map((r) => r.name))
  const target = unused(rows[0].path, names)
  const base = projectPath(dir)
  if (base !== null && !rows[0].file) {
    const entries: [string, string | Blob][] = [],
      directories = ['']
    for (const row of rows.slice(1)) {
      const path = row.path.slice(rows[0].path.length + 1)
      if (!valid(path)) throw Error('Недопустимый путь · ' + path)
      if (!row.file) directories.push(path + '/')
      else entries.push([path, (await decode(row.file)) ?? row.file.slice()])
    }
    return importProject((base ? base + '/' : '') + target + '/', entries, { directories, open: false })
  }
  for (const { path, file } of rows) {
    const name = pathOf(dir + '/' + target + path.slice(rows[0].path.length))
    if (file) await disk.writeFile(name, await file.arrayBuffer(), true)
    else await disk.mkdir(name)
  }
  return base === null ? null : (base ? base + '/' : '') + target
}
async function decode(file: File) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      await file.arrayBuffer(),
    )
    if (!text.includes('\0')) return text
  } catch (e) {
    if (!(e instanceof TypeError)) throw e
  }
}
async function importDropped(
  handles: (FileSystemEntry | File)[],
  w: Target,
  open: Open,
  dropTarget?: string,
) {
  const app = w?.app
  const destination = dropTarget || app?.dropDirectory?.()
  const base = w?.id === 'editor' ? w.app.snapshot?.().base || '' : ''
  const media: Record<string, File[]> = { music: [], video: [] }
  const pending = []
  let skipped = 0
  for (const handle of handles) {
    const rows: Row[] = []
    if ('isDirectory' in handle) await walk(handle, handle.name, rows)
    else rows.push({ file: handle, path: handle.name })
    if (!w && !destination && !/\.zip$/i.test(rows[0].path)) {
      await copy(rows, desktop)
      continue
    }
    if (destination) {
      await copy(rows, destination)
      continue
    }
    const { path: name, file } = rows[0]
    if (w && app?.addFiles) {
      const type = w.id === 'music' ? 'audio/' : 'video/'
      for (const row of rows)
        if (row.file) {
          if (playerFor(row.path) === w.id || row.file.type.startsWith(type)) media[w.id].push(row.file)
          else skipped++
        }
    } else if (file && app?.wallpaper && file.type.startsWith('image/')) await app.wallpaper(file)
    else if (file && /\.zip$/i.test(name) && !['editor', 'browser'].includes(w?.id ?? '')) {
      if (!w) await copy(rows, desktop)
      try {
        pending.push(await openArchive(file))
      } catch {
        if (w) await copy(rows, desktop)
        notify('ZIP сохранён на рабочем столе без распаковки')
      }
    } else {
      const path = await copy(rows, pathOf(root + '/' + base))
      if (path && (path.endsWith('/') || files.has(path) || w?.id === 'browser')) pending.push(path)
      else notify('Сохранено в ' + root + '/' + base)
    }
  }
  if (destination) {
    app?.revealDirectory?.(destination)
    return
  }
  for (const [id, items] of Object.entries(media)) if (items.length) await open(id)?.addFiles?.(items)
  if (pending.length) {
    const target = w && getWindow(w.key) === w ? w : null
    if (w?.id === 'editor' && !target) return
    if (target?.id === 'ast') {
      focusWindow(target.key)
      target.app.openFile?.(root + '/' + pending.at(-1))
    } else if (target?.id === 'browser') {
      focusWindow(target.key)
      const path = pending.at(-1)!
      target.app.navigate?.(fileURL(path.endsWith('/') ? path + 'index.html' : path))
    } else {
      if (target?.id === 'editor') focusWindow(target.key)
      const editor = target?.id === 'editor' ? target.app : open('editor')
      for (const path of pending)
        path.endsWith('/') ? editor?.openPath?.(path) : editor?.openFile?.(path)
    }
  }
  if (skipped) notify('Плеер не поддерживает файлов · ' + skipped + '. Перетащите их в «Файлы».')
}

const internalType = 'application/x-scope-entry'
function destination(el: Element, w: Target): string | undefined | null {
  const folder = el.closest<HTMLElement>('[data-destination]')?.dataset.destination
  if (folder) return folder
  if (el.closest('[data-place], .locations')) return null
  return w ? w.app.dropDirectory?.() : desktop
}
// A tree drag is local to Editor. Only a drop within the same tree moves the original.
function accepts(source: DragSource, w: Target, dir?: string | null) {
  if (source.editor && w?.id !== 'editor') return false
  if (source.paths?.length > 1)
    return !!dir && source.paths.every((path) => dir !== path && !dir.startsWith(path + '/'))
  if (!source.directory) return true
  if (dir) return dir !== source.path && !dir.startsWith(source.path + '/')
  return !source.editor
}
function copyOnly(source: DragSource, w: Target) {
  return (
    source.paths?.some((path) => protectedPath(path) || readOnly(path)) ||
    protectedPath(source.path) ||
    readOnly(source.path) ||
    (w?.id === 'editor' && source.editor !== w.key)
  )
}
export async function internalDrop(source: DragSource, w: Target, el: Element, copy: boolean) {
  const path = source.path
  const dir = destination(el, w)
  if (!accepts(source, w, dir)) return
  if (dir) {
    if (readOnly(dir)) throw Error('Папка доступна только для чтения')
    const move = !copy && !copyOnly(source, w)
    for (const item of source.paths || [path]) {
      const result = await transferInto(item, dir, move)
      if (result) w?.app.revealDirectory?.(dir)
    }
    return
  }
  if (!w) return
  if (w.id === 'settings') {
    if (source.directory) throw Error('Выберите изображение')

    return wallpaperFromDisk(path)
  }
  if (w.id === 'terminal') {
    if (readOnly(path)) throw Error('Сначала скопируйте материалы в домашнюю папку')
    const dir = source.directory ? path : pathOf(path + '/..')
    return emit('terminal-directory', dir)
  }
  if (!['browser', 'editor', 'music', 'video', 'ast'].includes(w.id))
    throw Error('Выберите папку назначения')
  focusWindow(w.key)
  if (w.app.addFiles || w.id === 'ast') {
    if (source.directory) throw Error('Перетащите файл')
    return w.app.openFile?.(path)
  }
  if (w.id === 'editor' && !source.directory) return openEditor(path, { target: w })
  let key = projectPath(path)
  if (key === null) {
    const target = await transferInto(path, root, false)
    if (!target) return
    key = projectPath(target)
  }
  if (w.id === 'browser') return w.app.navigate?.(fileURL(key + (source.directory ? '/index.html' : '')))
  return w.app.openPath?.(key + '/')
}
export function installDrops(open: Open) {
  const banner = document.createElement('div')
  banner.id = 'drop-hint'
  banner.hidden = true
  document.body.append(banner)
  const target = (e: DragEvent) =>
    getWindow((e.target as Element).closest<HTMLElement>('[data-window]')?.dataset.window ?? '')
  const external = (e: DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files')
  let over: Target,
    dragged: DragSource | null = null,
    highlight: Element | null = null
  const internal = (e: DragEvent) =>
    dragged && Array.from(e.dataTransfer?.types || []).includes(internalType)
  window.addEventListener('dragstart', (e) => {
    if (!(e.target instanceof Element)) return
    const row = e.target.closest<HTMLElement>(
      '.volume-row[draggable=true], .editor [draggable=true][data-entry]',
    )
    if (!row?.dataset.entry || !e.dataTransfer) return
    const list = row.closest('.list')
    const rows =
      row.classList.contains('selected') && list
        ? [...list.querySelectorAll<HTMLElement>('[data-entry].selected')]
        : [row]
    if (rows.some((node) => !node.draggable)) return e.preventDefault()
    dragged = {
      paths: topLevel(rows.flatMap((node) => (node.dataset.entry ? [node.dataset.entry] : []))),
      path: row.dataset.entry,
      directory: !!row.querySelector('[data-action=cd],[data-dir]'),
      editor: row.closest<HTMLElement>('[data-app=editor]')?.dataset.window,
    }
    e.dataTransfer.setData(internalType, dragged.path)
    e.dataTransfer.effectAllowed = 'copyMove'
  })
  function leave() {
    document.body.classList.remove('file-drag')
    banner.hidden = true
    over?.el.classList.remove('drop-target')
    over = null
    highlight?.classList.remove('file-target')
    highlight = null
  }
  function hover(e: DragEvent) {
    if (!e.dataTransfer || !(e.target instanceof Element)) return
    if (!external(e) && !internal(e)) return
    e.preventDefault()
    e.stopPropagation()
    const w = target(e)
    const folder = destination(e.target, w)
    if (dragged && internal(e) && !accepts(dragged, w, folder)) {
      leave()
      e.dataTransfer.dropEffect = 'none'
      return
    }
    const copy = !dragged || !internal(e) || e.ctrlKey || e.altKey || copyOnly(dragged, w) || !folder
    const blocked = (folder && readOnly(folder)) || (!folder && e.target.closest('.locations'))
    e.dataTransfer.dropEffect = blocked ? 'none' : copy ? 'copy' : 'move'
    document.body.classList.add('file-drag')
    highlight?.classList.remove('file-target')
    highlight = e.target.closest('[data-destination]')
    highlight?.classList.add('file-target')
    over?.el.classList.remove('drop-target')
    over = highlight && w?.id === 'editor' ? null : w
    over?.el.classList.add('drop-target')
    banner.hidden = !blocked && (w?.id === 'editor' || !!folder)
    if (banner.hidden) return
    banner.textContent =
      (blocked ? 'Только чтение' : '') ||
      (internal(e) && w?.id === 'terminal' ? 'Открыть терминал в папке' : '') ||
      (
        {
          ast: 'Открыть в AST',
          music: 'Добавить музыку',
          video: 'Добавить видео',
          settings: 'Установить обои',
          browser: 'Открыть в браузере',
        } as Record<string, string>
      )[w?.id ?? ''] ||
      'Добавить файлы, папки или ZIP'
  }
  for (const type of ['dragenter', 'dragover'] as const) window.addEventListener(type, hover, true)
  window.addEventListener(
    'dragleave',
    (e) => {
      if (!e.relatedTarget) leave()
    },
    true,
  )
  window.addEventListener(
    'dragend',
    () => {
      dragged = null
      leave()
    },
    true,
  )
  window.addEventListener(
    'drop',
    (e) => {
      leave()
      if (!external(e) && !internal(e)) return
      if (!e.dataTransfer || !(e.target instanceof Element)) return
      e.preventDefault()
      e.stopPropagation()
      if (document.querySelector('dialog[open]')) return
      const w = target(e)
      if (w) w.focus()
      if (dragged && internal(e)) {
        const source = dragged
        dragged = null
        internalDrop(source, w, e.target, e.ctrlKey || e.altKey).catch((err) => notify(err.message))
        return
      }
      if (e.target.closest('.locations') && !e.target.closest('[data-destination]'))
        return notify('Выберите папку назначения')
      if (readOnly(destination(e.target, w) || '')) return notify('Папка доступна только для чтения')
      importDropped(
        capture(e.dataTransfer),
        w,
        open,
        e.target.closest<HTMLElement>('[data-destination]')?.dataset.destination,
      ).catch((err) => notify('Ошибка импорта · ' + err.message))
    },
    true,
  )
}
