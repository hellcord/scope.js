import { applicationInfo } from '../runtime/app-entry.ts'
import { files } from '../filesystem/workspace.ts'
import { projectPath, home } from '../filesystem/disk.ts'
import { bundleInfo, inPackages } from '../runtime/package-volume.ts'
import { emit } from 'std:events'
import { notify } from 'app:panel'

// Display metadata only. Never use a manifest to decide whether code is trusted.
export type ApplicationInfo = Partial<ReturnType<typeof applicationInfo>> & {
  title: string
  dir?: string
}
export function applicationAt(path: string): ApplicationInfo | undefined {
  if (!path?.endsWith('.app')) return
  if (inPackages(path)) return bundleInfo(path)
  const key = projectPath(path)
  const dir = key && key + '/'
  if (!dir)
    return {
      title: path.split('/').pop()!.slice(0, -4),
      error: 'Для запуска скопируйте пакет в домашнюю папку',
    }
  return { ...applicationInfo(path, (entry) => files.get(dir + entry)), dir }
}
export function applicationLink(link: { folder?: string } | null | undefined) {
  return link?.folder && applicationAt(home + '/' + link.folder.replace(/\/$/, ''))
}
export function runApplication(path: string, info: { dir?: string; error?: string; id?: string }) {
  if (info.error) return notify(info.error)
  if (info.dir) emit('open-local-app', { dir: info.dir, id: info.id })
  else emit('run-bundle', path)
}
