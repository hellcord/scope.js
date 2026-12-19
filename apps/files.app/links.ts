import { applicationLink, runApplication } from 'std:bundles'
import { files, valid } from 'std:workspace'
import { projectPath } from 'std:disk'
import { emit } from 'std:events'
import { notify } from 'app:panel'
import { names } from 'std:catalog'

export const suffix = '.scope-link'
export function linkAt(path: string) {
  if (!path.endsWith(suffix)) return
  return parseLink(files.get(projectPath(path) ?? ''))
}
export function parseLink(text: string | undefined) {
  if (!text) return
  try {
    const target = JSON.parse(text)
    if (typeof target.app === 'string' && /^[a-z][a-z0-9_]*$/.test(target.app))
      return { app: target.app }
    if (typeof target.file === 'string' && valid(target.file)) return { file: target.file }
    if (typeof target.folder === 'string' && valid(target.folder.replace(/\/$/, '')))
      return { folder: target.folder }
  } catch {
    // Invalid shortcuts can still be opened as text.
  }
}
export function launchLink(target: ReturnType<typeof parseLink>) {
  if (!target) return
  if (target.app) {
    if (!Object.hasOwn(names, target.app)) return notify('Приложение не установлено')
    return emit('open', target.app)
  }
  const bundle = applicationLink(target)
  if (bundle) return runApplication(target.folder, bundle)
  if (target.folder) return emit('open-directory', target.folder)
  if (target.file.endsWith(suffix)) return emit('edit', target.file)
  emit('open-file', { path: target.file })
}
