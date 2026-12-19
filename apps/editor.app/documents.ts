import { disk, projectPath, root } from 'std:disk'
import { change, files, download, saveFile } from 'std:workspace'
import { downloadFile } from 'app:files'
import { emit, on } from 'std:events'
import { notify } from 'app:panel'

// Project documents use relative keys. Other volumes keep their absolute paths
// and write back to the original file without importing a copy into the project.
const external = new Map<string, string>()
const pending = new Map<string, Promise<void>>()
const editors = new Map<string, Set<string>>()

function release(path: string) {
  if (pending.has(path)) return
  for (const paths of editors.values()) if (paths.has(path)) return
  external.delete(path)
}

// Only release previously opened tabs. A newly read file can still be waiting
// for its editor window to mount.
export function pruneDocuments(key: string, opened: string[]) {
  const previous = editors.get(key)
  const paths = new Set(opened.filter((path) => path.startsWith('/')))
  if (paths.size) editors.set(key, paths)
  else editors.delete(key)
  if (previous) for (const path of previous) if (!paths.has(path)) release(path)
}

export const absolute = (path: string) => (path.startsWith('/') ? path : root + '/' + path)
export const textOf = (path: string) => (path?.startsWith('/') ? external.get(path) : files.get(path))
export const hasDocument = (path: string) => textOf(path) !== undefined

async function readText(path: string) {
  const text = await disk.readFile(path, 'utf8')
  if (text.includes('\0')) throw Error('В Editor можно открыть только текст')
  return text
}

// Stage reads until the whole scene is ready. A superseded scene must not
// leave unowned documents in the cache or overwrite another window's edits.
export async function restoreDocuments(paths: string[], current: () => boolean) {
  const results = await Promise.allSettled(paths.map(readText))
  if (!current()) return false
  results.forEach((result, index) => {
    const path = paths[index]
    if (result.status === 'fulfilled' && !external.has(path)) external.set(path, result.value)
  })
  return true
}

export async function readDocument(path: string, refresh = false) {
  if (pending.has(path)) return
  const previous = external.get(path)
  const text = await readText(path)
  if (previous !== external.get(path) && (refresh || external.has(path))) return
  if (pending.has(path) || text === external.get(path)) return
  external.set(path, text)
  emit('document', { path, text })
}

export function editDocument(path: string, text: string, origin?: unknown) {
  if (!path.startsWith('/')) return change(path, text, 'editor', origin)
  external.set(path, text)
  emit('document', { path, text, origin })
  const task = (pending.get(path) || Promise.resolve()).then(async () => {
    if (pending.get(path) !== task) return
    try {
      await disk.writeFile(path, text)
      if (pending.get(path) === task) {
        pending.delete(path)
        release(path)
      }
    } catch (error) {
      notify(
        'Не удалось сохранить ' +
          path +
          ' · ' +
          (error instanceof Error ? error.message : String(error)),
      )
    } finally {
      if (pending.get(path) === task) pending.delete(path)
    }
  })
  pending.set(path, task)
}
export function saveDocument(path: string) {
  if (!path) return
  if (!path.startsWith('/')) return saveFile(path)
  const text = textOf(path)
  if (!disk.readOnly(path) && text !== undefined) editDocument(path, text)
}
export function downloadDocument(path: string) {
  if (!path.startsWith('/')) return download(path)
  return downloadFile(path).catch((e) => notify(e.message))
}
on('disk', (path: string) => {
  if (external.has(path) && !pending.has(path))
    readDocument(path, true).catch(() => {
      if (!external.has(path) || pending.has(path)) return
      external.delete(path)
      emit('document', { path })
    })
})
on('move-entry', ({ from, to }: { from: string; to: string }) => {
  for (const [path, text] of [...external]) {
    if (path !== from && !path.startsWith(from + '/')) continue
    const target = to + path.slice(from.length)
    const next = projectPath(target) ?? target
    external.delete(path)
    if (next.startsWith('/')) external.set(next, text)
    emit('document-moved', { path, next })
  }
})
