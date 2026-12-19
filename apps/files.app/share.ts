import { files, assets, importProject, valid } from 'std:workspace'
import { approve } from 'app:dialogs'
import { notify } from 'app:panel'

const visible = (path: string) => valid(path) && !path.split('/').some((s) => s.startsWith('.'))
export async function exportProject(dir = '') {
  try {
    if (
      !dir &&
      !(await approve(
        'Скачать домашнюю папку?',
        'Скачать ZIP',
        'В архив попадут все файлы из домашней папки, кроме скрытых.',
        false,
      ))
    )
      return
    const { zip, strToU8 } = await import('fflate')
    const data = Object.create(null)
    for (const [path, text] of files) {
      if (path.startsWith(dir) && visible(path.slice(dir.length)))
        data[path.slice(dir.length)] = strToU8(text)
    }
    for (const [path, blob] of assets) {
      if (path.startsWith(dir) && visible(path.slice(dir.length)))
        data[path.slice(dir.length)] = new Uint8Array(await blob.arrayBuffer())
    }
    if (!Object.keys(data).length) throw Error('Нет файлов для экспорта')
    const zipData = await new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) =>
      zip(data, { level: 3 }, (e, result) => (e ? reject(e) : resolve(result))),
    )
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([zipData], { type: 'application/zip' }))
    a.download = (dir.split('/').at(-2) || 'user') + '.zip'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  } catch (e) {
    notify(e instanceof Error ? e.message : String(e))
  }
}
export async function openArchive(file: File) {
  const { unzip } = await import('fflate')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const items = await new Promise<Record<string, Uint8Array<ArrayBuffer>>>((resolve, reject) =>
    unzip(bytes, { filter: ({ name }) => valid(name) }, (e, result) =>
      e ? reject(e) : resolve(result),
    ),
  )
  const entries: [string, string | Blob][] = []
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  for (const [path, bytes] of Object.entries(items)) {
    if (!bytes.includes(0)) {
      try {
        entries.push([path, decoder.decode(bytes)])
        continue
      } catch {}
    }
    entries.push([path, new Blob([bytes])])
  }
  const target = await importProject(file.name.replace(/\.zip$/i, '') + '/', entries, { open: false })
  return target
}
