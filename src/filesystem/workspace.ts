import { ask } from 'app:dialogs'
import { examples } from '../content/examples.ts'
import { emit } from 'std:events'
import { read, save } from 'std:storage'
import { notify } from 'app:panel'

import { library } from './storage.ts'

import { ScopeFS, documentValue, type NodeChange, type Rename } from './scope-fs.ts'

// Everything under /home/user belongs to this volume, even without Linux.
// The maps below index its contents for synchronous editor and browser views.
export const files = new Map<string, string>(),
  assets = new Map<string, Blob>(),
  folders = new Set<string>()
export const desktopDir = 'Desktop/'
const storageError = () => notify('Не удалось записать домашнюю папку. Проверьте место в браузере.')
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('scope-home') : null
async function commit(records: NodeChange[], marker?: string, metadata?: unknown) {
  await library.saveNodes(records, marker, metadata)
  if (records.length) channel?.postMessage(records.map((row) => row.path))
}
const initialized = await library.get('home-ready')
export const homeFS = new ScopeFS(initialized ? await library.list('home/') : [], commit, storageError)
if (!initialized) {
  const legacy = await library.get('project-ready')
  const entries = legacy
    ? (await library.list('file/')).map(({ path, text }) => [path, text])
    : Object.entries(read('project', examples))
  for (const [key, value] of entries) homeFS.put('/' + key, value)
  for (const folder of read<string[]>('folders', [])) {
    const path = '/' + folder.replace(/\/$/, '')
    if (valid(path.slice(1)) && !homeFS.entries.has(path)) homeFS.mkdirp(path)
  }
}
if (homeFS.entries.has('/Desktop') && homeFS.lookup('/Desktop').type !== 'dir') {
  let path = '/Desktop.txt'
  for (let n = 2; homeFS.entries.has(path); n++) path = '/Desktop-' + n + '.txt'
  homeFS.rename('/Desktop', path)
}
homeFS.mkdirp('/Desktop')
await homeFS.flush()
export const privateHome = (path: string) =>
  [
    '.scope',
    '.cache',
    '.config',
    '.local',
    '.npm',
    '.bun',
    '.ssh',
    '.gnupg',
    '.aws',
    '.npmrc',
    '.netrc',
    '.bash_history',
    '.node_repl_history',
    '.gitconfig',
    '.git-credentials',
    '.bashrc',
    '.profile',
    '.bash_profile',
  ].includes(path.split('/')[0])
function index(paths: string[], source: string, rename?: Rename) {
  const events: [string, unknown][] = []
  for (const path of paths) {
    const key = path.slice(1)
    if (!key || privateHome(key)) continue
    const node = homeFS.entries.get(path)
    const dir = key + '/'
    const wasFolder = folders.has(dir)
    const wasText = files.has(key)
    const wasAsset = assets.has(key)
    const previous = files.get(key)
    if (node?.type === 'dir') folders.add(dir)
    else folders.delete(dir)
    if (wasFolder !== folders.has(dir))
      events.push(['directory', { path: dir, exists: folders.has(dir), source }])
    const value =
      node?.type === 'file'
        ? documentValue(node.data instanceof Blob ? node.data : node.data.subarray(0, node.size))
        : undefined
    if (typeof value === 'string') files.set(key, value)
    else files.delete(key)
    if (value instanceof Blob) assets.set(key, value)
    else assets.delete(key)
    if ((wasText || files.has(key)) && previous !== files.get(key))
      events.push(['file', { path: key, text: files.get(key), source, origin: editOrigin }])
    if (wasAsset || assets.has(key)) events.push(['asset', key])
  }
  if (source === 'init') return
  const move = rename && { from: '/home/user/' + rename.path, to: '/home/user/' + rename.next }
  if (rename) {
    emit('rename', rename)
    if (move && source === 'linux') emit('move-entry', move)
  }
  if (paths.length)
    emit('home-change', {
      paths: paths.map((path) => '/home/user' + path),
      source,
      move,
    })
  for (const [type, detail] of events) emit(type, detail)
  if (active && !files.has(active)) activate(files.keys().next().value)
  if (paths.length && ['linux', 'tab', 'migration'].includes(source))
    emit('disk', '/home/user' + paths[0])
}
let editOrigin: unknown
index([...homeFS.entries.keys()], 'init')
homeFS.onChange = index
document.addEventListener('visibilitychange', () => {
  if (document.hidden) homeFS.flush().catch(storageError)
})
// Stage imports off the live volume. A failed read or interrupted transaction
// leaves both the previous tree and the migration marker untouched.
export async function migrateVolume(marker: string, populate: (fs: ScopeFS) => unknown) {
  const saved = await library.get(marker)
  if (saved) return saved
  await homeFS.flush()
  const stage = new ScopeFS(await library.list('home/'))
  const metadata = (await populate(stage)) ?? true
  const rows = [...stage.dirty].map((path) => stage.record(path))
  await commit(rows, marker, metadata)
  homeFS.receive(rows, 'migration')
  return metadata
}
if (channel)
  channel.onmessage = async ({ data }) => {
    if (
      !Array.isArray(data) ||
      data.some((path) => typeof path !== 'string' || !path.startsWith('/') || path === '/')
    )
      return
    try {
      await homeFS.flush()
      homeFS.receive(await library.nodes(data))
    } catch {
      storageError()
    }
  }
export let active: string | undefined = read('active', 'main.js')
if (active && !files.has(active)) active = files.keys().next().value
if (read<string[] | null>('tabs', null)?.length === 0 || active === '') active = undefined
export let projectDirectory = ''
export async function saveFile(path: string) {
  if (!files.has(path)) return
  try {
    await homeFS.flush()
    notify('Сохранено · ' + path)
  } catch {
    notify('Не удалось сохранить ' + path)
  }
}
export function activate(path: string | undefined, dir = projectDirectory) {
  projectDirectory = dir

  active = path
  save('active', path || '')
  emit('active', path)
}
export { isJS } from './project.ts'
export function valid(path: string) {
  return (
    path.length > 0 &&
    path.split('/').every((part) => part && !['.', '..'].includes(part)) &&
    !/[\x00-\x1f\\]/.test(path)
  )
}

export function allFolders() {
  return new Set(folders)
}
export function folder(path: string) {
  if (!path.endsWith('/') || !valid(path.slice(0, -1))) return false
  homeFS.as('workspace', () => homeFS.mkdirp('/' + path.slice(0, -1)))
  return true
}
export function problem(path: string) {
  if (!valid(path) || privateHome(path)) return 'Проверьте имя и путь'
  if (homeFS.entries.has('/' + path)) return 'Это имя уже занято'
  if ([...files.keys(), ...assets.keys()].some((p) => path.startsWith(p + '/')))
    return 'Вместо родительской папки указан файл'
}
export async function newFolder(base = '') {
  const name = await ask('Новая папка', 'Новая папка', {
    symbol: 'Folder',
    validate: (value) => problem(base + value),
  })
  if (name && folder(base + name + '/')) return base + name + '/'
}
export function change(path: string, text: string | undefined, source = 'editor', origin?: unknown) {
  if (!valid(path) || files.get(path) === text || (!files.has(path) && problem(path))) return
  editOrigin = origin
  try {
    homeFS.as(source, () =>
      text === undefined ? homeFS.remove('/' + path, false) : homeFS.put('/' + path, text),
    )
  } finally {
    editOrigin = undefined
  }
}
export function add(path: string, text = '') {
  const reason = problem(path)
  if (reason) {
    notify(reason)
    return false
  }
  change(path, text, 'new')
  return true
}
export async function create(base = '') {
  const value = await ask('Новый файл', 'script.js', {
    symbol: 'FilePlus2',
    selectStem: true,
    validate: (name) => problem(base + name),
  })
  if (value && add(base + value)) emit('edit', base + value)
}
export async function importEntries(
  entries: Iterable<[string, string | Blob]>,
  dirs: Iterable<string>,
  source = 'import',
) {
  homeFS.as(source, () => {
    for (const dir of dirs) homeFS.mkdirp('/' + dir.replace(/\/$/, ''))
    for (const [key, value] of entries) homeFS.put('/' + key, value, true)
  })
  await homeFS.flush()
}
export function download(path: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([files.get(path) ?? ''], { type: 'text/plain' }))
  a.download = path.split('/').pop() ?? path
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
export async function importProject(
  dir: string,
  entries: Iterable<[string, string | Blob]>,
  { open = true, directories = [] }: { open?: boolean; directories?: string[] } = {},
) {
  if (!dir.endsWith('/') || !valid(dir.slice(0, -1))) throw Error('Неверное имя папки')
  const base = dir.slice(0, -1)
  const taken = allFolders()
  let target = base
  for (let n = 2; files.has(target) || assets.has(target) || taken.has(target + '/'); n++)
    target = base.endsWith('.app') ? base.slice(0, -4) + '-' + n + '.app' : base + '-' + n
  target += '/'
  const staged = new Map<string, string | Blob>()
  const dirs = new Set<string>()
  for (const [path, text] of entries) {
    if (!valid(path) || (!(text instanceof Blob) && (typeof text !== 'string' || text.includes('\0'))))
      throw Error('Проверьте файл ' + path)
    const key = target + path
    if (staged.has(key) || dirs.has(key)) throw Error('Конфликт имён · ' + key)
    for (let i = key.indexOf('/'); i >= 0; i = key.indexOf('/', i + 1)) {
      dirs.add(key.slice(0, i))
      if (files.has(key.slice(0, i)) || assets.has(key.slice(0, i)) || staged.has(key.slice(0, i)))
        throw Error('Конфликт имён · ' + key)
    }
    staged.set(key, text)
  }
  if (!staged.size && !directories.length) throw Error('В папке нет файлов')
  await importEntries(
    staged,
    directories.map((name) => target + name),
  )
  if (open) emit('folder', target)
  else emit('imported', target)
  return target
}
