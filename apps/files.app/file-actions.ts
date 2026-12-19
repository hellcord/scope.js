import { applicationAt, runApplication } from 'std:bundles'
import { wallpaperFromDisk } from 'app:settings'
import { names } from 'std:catalog'
import { playerFor, imageType } from 'std:media'
import { exportProject, openArchive } from './share.ts'
import { inPackages } from 'std:volume'
import { readOnly } from 'std:lessons'
import { root, canonical, disk, pathOf, projectPath, protectedPath } from 'std:disk'
import { emit } from 'std:events'
import { notify } from 'app:panel'
import { ask, approve, details } from 'app:dialogs'
import { suffix, linkAt } from './links.ts'
import { isJS, assets, files } from 'std:workspace'
import { fileURL } from 'std:resources'

const nameOf = (path: string) => path.split('/').pop()!
export const checkName = (value: string) =>
  /[/\\\x00-\x1f]/.test(value) || ['.', '..'].includes(value) ? 'Укажите имя без разделителей пути' : ''
type Entry = { name: string; directory?: boolean; size?: number; display?: string }
let clipboard: { paths: string[]; move: boolean; busy?: boolean } | null = null
const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+'
// A selected folder already includes its descendants in a search or tree.
export function topLevel(paths: Iterable<string>) {
  const keys = new Set(paths)
  return [...keys].filter((path) => {
    for (let i = path.lastIndexOf('/'); i > 0; i = path.lastIndexOf('/', i - 1))
      if (keys.has(path.slice(0, i))) return false
    return true
  })
}
function take(input: string | string[], move: boolean) {
  const paths = topLevel(Array.isArray(input) ? input : [input])
  clipboard = { paths, move }
  const label = paths.length === 1 ? applicationAt(paths[0])?.title || nameOf(paths[0]) : paths.length
  notify((move ? 'Вырезано · ' : 'Скопировано · ') + label)
}
export async function paste(dir: string) {
  const current = clipboard
  if (!current || current.busy) return
  const { move, paths } = current
  if (paths.some((path) => dir === path || dir.startsWith(path + '/')))
    throw Error('Нельзя поместить папку в саму себя')
  current.busy = true
  try {
    for (const path of [...paths]) {
      await transferInto(path, dir, move)
      if (move) paths.shift()
    }
    if (move && current === clipboard) clipboard = null
  } finally {
    current.busy = false
  }
}
export async function availablePath(dir: string, name: string) {
  const names = new Set((await disk.list(dir)).map((r) => r.name))
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  let next = name
  for (let i = 2; names.has(next); i++) next = stem + '-' + i + name.slice(stem.length)
  return pathOf(dir + '/' + next)
}
export async function transferInto(path: string, dir: string, move = false) {
  const name = nameOf(path)
  if (move && canonical(path) === canonical(dir + '/' + name)) return
  const target = await availablePath(dir, name)
  await disk[move ? 'move' : 'copy'](path, target)
  return target
}
export const pasteEntry = (dir: string) => [
  'Вставить',
  clipboard ? () => paste(dir) : null,
  'Clipboard',
  mod + 'V',
]
export function folderActions(
  path: string,
  { newFile, newFolder, fetch }: Record<'newFile' | 'newFolder' | 'fetch', () => unknown>,
) {
  const key = projectPath(path)
  return [
    ...(!readOnly(path)
      ? [
          ['Новый файл', newFile, 'FilePlus2'],
          ['Новая папка', newFolder, 'Folder'],
          ['Загрузить по ссылке…', fetch, 'Download'],
          pasteEntry(path),
        ]
      : []),
    ['Открыть в новом окне', () => emit('new-directory', path), 'PanelsTopLeft'],
    ...(!readOnly(path) || inPackages(path)
      ? [['Терминал здесь', () => emit('terminal-directory', path), 'SquareTerminal']]
      : []),
    ...(key !== null ? [['Скачать ZIP', () => exportProject(key ? key + '/' : ''), 'FileArchive']] : []),
  ]
}
export const fileSize = (n: number | undefined) =>
  n == null
    ? ''
    : n < 1024
      ? n + ' Б'
      : n < 1048576
        ? (n / 1024).toFixed(1) + ' КБ'
        : (n / 1048576).toFixed(1) + ' МБ'

export function compareEntries(a: Entry, b: Entry, sort: string) {
  const ext = (name: string) => name.split('.').pop()!
  return (
    Number(!!b.directory) - Number(!!a.directory) ||
    (sort === 'size'
      ? (b.size ?? 0) - (a.size ?? 0)
      : sort === 'type'
        ? ext(a.name).localeCompare(ext(b.name))
        : 0) ||
    (a.display || a.name).localeCompare(b.display || b.name, 'ru', { numeric: true })
  )
}
export async function rename(path: string, directory: boolean) {
  const parent = pathOf(path + '/..')
  const link = !directory && linkAt(path)
  const name = link ? nameOf(path).slice(0, -suffix.length) : nameOf(path)
  const filename = (value: string) => (link ? value + suffix : value)
  const names = new Set((await disk.list(parent)).map((row) => row.name))
  const next = await ask('Переименовать', name, {
    accept: 'Переименовать',
    selectStem: !directory && !link,
    validate: (value) =>
      checkName(value) || (value !== name && names.has(filename(value)) ? 'Это имя уже занято' : ''),
  })
  if (next && next !== name) await disk.move(path, pathOf(parent + '/' + filename(next)))
}
export async function remove(path: string, directory: boolean) {
  if (
    await approve(
      'Удалить «' + nameOf(path) + '»?',
      'Удалить',
      directory
        ? 'Папка и всё её содержимое будут удалены безвозвратно.'
        : 'Восстановить файл будет нельзя.',
    )
  )
    await disk.remove(path, !!directory)
}
export async function downloadFile(path: string) {
  const a = document.createElement('a')
  a.download = nameOf(path)
  a.href = URL.createObjectURL(new Blob([await disk.readFile(path)]))
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 3000)
}
export function openAsset(path: string) {
  const key = projectPath(path)
  if (key === null) return
  if (playerFor(path)) return emit('open-file', { path })
  if (/\.(png|jpe?g|gif|webp|avif)$/i.test(path)) return emit('browse', fileURL(key))
  return details(
    nameOf(path),
    path +
      '\nДвоичный файл · ' +
      assets.get(key)?.size.toLocaleString('ru') +
      ' Б\nЧтобы сохранить копию на компьютер, выберите «Скачать» в контекстном меню.',
  )
}
export function openWith(path: string, preview?: (() => unknown) | null) {
  const key = projectPath(path)
  const player = playerFor(path)
  const apps = []
  if (player) apps.push(player)
  if (
    !player &&
    !(key !== null && assets.has(key)) &&
    !/\.(png|jpe?g|gif|webp|avif|zip|bin|wasm|pdf)$/i.test(path)
  )
    apps.push('editor')
  if (isJS(path) && !(key !== null && assets.has(key))) apps.push('ast')
  if (key !== null) apps.push('browser')
  const entries: [string, () => unknown][] = apps.map((app) => [
    names[app],
    () => emit('open-file', { path, app }),
  ])
  if (preview) entries.push(['Explorer', preview])
  return entries.length ? [['Открыть с помощью', entries, 'PanelsTopLeft', '›']] : []
}
export function copyPath(path: string) {
  return [
    'Копировать путь',
    async () => {
      await navigator.clipboard.writeText(path)
      notify('Путь скопирован')
    },
    'Clipboard',
  ]
}
export function editActions(path: string, directory: boolean, pasteDir = directory ? path : null) {
  if (protectedPath(path)) return []
  return [
    ['Вырезать', () => take(path, true), 'Scissors', mod + 'X'],
    ['Копировать', () => take(path, false), 'Copy', mod + 'C'],
    ...(pasteDir ? [pasteEntry(pasteDir)] : []),
    ['Переименовать', () => rename(path, directory), 'Pencil', 'F2'],
    ['Удалить', () => remove(path, directory), 'Trash2', 'Del'],
    null,
  ]
}
export function entryActions(
  path: string,
  directory: boolean,
  open: () => unknown,
  extra: (unknown[] | null)[] = [],
) {
  const key = projectPath(path)
  const bundle = directory ? applicationAt(path) : undefined
  const shortcut = !directory && linkAt(path)
  const editable = !shortcut && key !== null && !(key !== null && assets.has(key))
  return [
    ...(bundle
      ? [
          ['Запустить', () => runApplication(path, bundle), 'Play'],
          ['Показать содержимое', () => emit('open-directory', path), 'FolderOpen'],
        ]
      : [['Открыть', open, directory ? 'FolderOpen' : 'FileText']]),
    ...(bundle?.dir && !bundle.error
      ? [['Установить приложение', () => emit('install-package', key + '/'), 'Download']]
      : []),
    ...(!directory && !shortcut
      ? openWith(path, playerFor(path) ? () => emit('preview-file', path) : null)
      : []),
    ...(!directory && imageType(path)
      ? [['Установить как обои', () => wallpaperFromDisk(path), 'Monitor']]
      : []),
    ...(directory && key !== null
      ? [['Скачать ZIP', () => exportProject(key ? key + '/' : ''), 'FileArchive']]
      : []),
    ...(!directory && /\.zip$/i.test(path)
      ? [
          [
            'Распаковать в домашнюю папку',
            async () => {
              const dir = await openArchive(new File([await disk.readFile(path)], nameOf(path)))
              emit('open-directory', root + '/' + dir)
            },
            'FileArchive',
          ],
        ]
      : []),
    ...(editable && directory
      ? [['Открыть в редакторе', () => emit('folder', key ? key + '/' : '.'), 'CodeXml']]
      : []),
    ...(editable && !directory
      ? [['Открыть в браузере', () => emit('browse', fileURL(key)), 'Globe']]
      : []),
    ...(directory ? [['Открыть в новом окне', () => emit('new-directory', path), 'PanelsTopLeft']] : []),
    ...(readOnly(path) ? [['Копировать', () => take(path, false), 'Copy', mod + 'C']] : []),
    ...(directory && (!readOnly(path) || inPackages(path))
      ? [['Терминал здесь', () => emit('terminal-directory', path), 'SquareTerminal']]
      : []),
    copyPath(path),
    ...extra,
    ...(!directory ? [['Скачать', () => downloadFile(path), 'Download']] : []),
    null,
    ...editActions(path, directory),
    [
      'Свойства',
      async () => {
        const info = directory
          ? (await disk.list(path)).length + ' эл.'
          : (await disk.readFile(path)).byteLength.toLocaleString('ru') + ' Б'
        return details(
          nameOf(path),
          path + '\n' + (directory ? 'Папка' : 'Файл') + ' · ' + info,
          directory ? 'Folder' : 'FileText',
        )
      },
      'Info',
    ],
  ]
}
const writable = (path: string) => !protectedPath(path)
const copyable = (path: string) => writable(path) || readOnly(path)
async function removeMany(paths: string[]) {
  const roots = topLevel(paths)
  const names = roots.slice(0, 5).map(nameOf).join('\n') + (roots.length > 5 ? '\n…' : '')
  if (
    await approve(
      'Удалить выбранные объекты (' + roots.length + ')?',
      'Удалить',
      names + '\n\nФайлы и содержимое папок будут удалены безвозвратно.',
    )
  )
    for (const path of roots) await disk.remove(path, true)
}
export function groupActions(paths: string[]) {
  return [
    ['Вырезать', paths.every(writable) ? () => take(paths, true) : null, 'Scissors', mod + 'X'],
    ['Копировать', paths.every(copyable) ? () => take(paths, false) : null, 'Copy', mod + 'C'],
    ['Удалить', paths.every(writable) ? () => removeMany(paths) : null, 'Trash2', 'Del'],
  ]
}
export function fileKey(e: KeyboardEvent, paths: string[], directory: boolean, dir: string) {
  if ((e.target as Element).closest('input, textarea, [contenteditable]') || e.altKey || e.shiftKey)
    return
  let action
  if (e.metaKey || e.ctrlKey) {
    if (e.code === 'KeyV' && clipboard) action = () => paste(dir)
    if (paths.length && e.code === 'KeyC' && paths.every(copyable)) action = () => take(paths, false)
    if (paths.length && e.code === 'KeyX' && paths.every(writable)) action = () => take(paths, true)
  } else if (paths.length && paths.every(writable)) {
    if (e.key === 'F2' && paths.length === 1) action = () => rename(paths[0], directory)
    if (e.key === 'Delete')
      action = () => (paths.length === 1 ? remove(paths[0], directory) : removeMany(paths))
  }
  if (!action) return
  e.preventDefault()
  e.stopPropagation()
  Promise.resolve(action()).catch((err) => notify(err.message))
}
