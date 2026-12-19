import { packageRoot, inPackages, packageList, packageBytes } from '../runtime/package-volume.ts'
import { readOnly, readLesson, listLessons } from '../content/lessons.ts'
import { documentValue } from './scope-fs.ts'
import { root, linux } from '../linux/linux.ts'
import { assets, homeFS, privateHome, migrateVolume } from './workspace.ts'

import { library } from './storage.ts'
import { emit, on } from 'std:events'
import { read, save } from 'std:storage'
export const home = root
export const desktop = home + '/Desktop'
export { root }
// Accept paths saved by versions with a separate Linux sidebar entry.
const guest = '/mnt/linux'
export function canonical(input: string) {
  const path = pathOf(input)
  return within(path, guest) ? path.slice(guest.length) || '/' : path
}
export function projectPath(input: string) {
  const path = canonical(input)
  if (!within(path, root)) return null
  const key = path.slice(root.length + 1)
  if (privateHome(key)) return null
  let prefix = ''
  for (const part of key.split('/')) {
    prefix += '/' + part
    if (homeFS.entries.get(prefix)?.type === 'symlink') return null
  }
  return key
}
let loading: ReturnType<typeof local> | undefined
async function local() {
  const { default: FS } = await import('@isomorphic-git/lightning-fs')
  const fs = new FS('scope-volume').promises
  for (const path of ['/home', home, '/tmp', '/opt', '/etc', '/var', '/usr', '/usr/share', '/mnt']) {
    try {
      await fs.mkdir(path)
    } catch (e) {
      if (!(e instanceof Object && 'code' in e) || e.code !== 'EEXIST') throw e
    }
  }
  const mounts = await fs.readdir('/mnt')
  if (mounts.includes('hellcord')) {
    let copy = 'hellcord.local'
    for (let i = 2; mounts.includes(copy); i++) copy = 'hellcord.local-' + i
    await fs.rename('/mnt/hellcord', '/mnt/' + copy)
    emit('notice', 'Старые материалы сохранены в /mnt/' + copy)
  }
  await fs.flush()
  return fs
}
const drive = () => (loading ??= local())
// The former local volume and the project used independent namespaces. Merge
// directories, but never replace a file when the two stores have the same name.
export async function prepareHome() {
  const moved = new Map<string, string>()
  await migrateVolume('home-v2', async (stage) => {
    const fs = await drive()
    const exists = (key: string) => stage.entries.get('/' + key)
    for (const dir of ['Documents', 'Downloads', 'Music', 'Videos'])
      if (!exists(dir)) stage.mkdir('/' + dir)
    async function merge(from: string, prefix: string) {
      for (const name of await fs.readdir(from)) {
        const source = from + '/' + name
        const directory = (await fs.stat(source)).isDirectory()
        const key = prefix + name
        let target = key
        for (
          let n = 1;
          (exists(target) && (!directory || exists(target)?.type !== 'dir')) || target === 'scope';
          n++
        )
          target = key + '.local-' + n
        if (target !== key) moved.set(source, home + '/' + target)
        if (directory) {
          if (!exists(target)) stage.mkdir('/' + target)
          await merge(source, target + '/')
        } else stage.put('/' + target, documentValue(new Uint8Array(await fs.readFile(source))), true)
      }
    }
    await merge(home, '')
    await migrateLocations(moved, true)
  })
}

export async function migrateLocations(moved: Map<string, string>, legacyHome = false) {
  const paths = [...moved].reverse()
  function location(path: string) {
    if (typeof path !== 'string') return path
    if (legacyHome)
      for (const base of [home, guest + home]) {
        const previous = base + '/scope'
        if (within(path, previous)) return base + path.slice(previous.length)
      }
    for (const [from, to] of paths) if (within(path, from)) return to + path.slice(from.length)
    return path
  }
  const editorKey = (path: string) => {
    const next = location(path)
    return next?.startsWith('/') ? (projectPath(next) ?? next) : next
  }
  function editor(
    data: {
      tabs: string[]
      path: string
      base: string
      drafts?: [string, { directory: string }][]
    } | null,
  ) {
    if (data?.tabs) {
      data.tabs = data.tabs.map(editorKey)
      data.path = editorKey(data.path)
      data.base = location(data.base)
      for (const [, draft] of data.drafts ?? []) draft.directory = location(draft.directory)
    }
    return data
  }
  type EditorState = Parameters<typeof editor>[0]
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith('scope:window:')) continue
    const name = key.slice('scope:'.length)
    if (key.endsWith(':editor')) save(name, editor(read<EditorState>(name, null)))
    if (key.endsWith(':source') || key.endsWith(':location')) {
      const path = read<string | null>(name, null)
      if (path !== null) save(name, location(path))
    }
  }
  const scenes = read<{ windows?: { id: string; state: EditorState }[] }[]>('scenes', [])
  for (const scene of scenes)
    for (const { id, state } of scene.windows ?? []) {
      if (id === 'editor') editor(state)
      if (state && (id === 'files' || id === 'ast')) state.path = location(state.path)
    }
  if (scenes.length) save('scenes', scenes)
  for (const prefix of ['music/', 'video/'])
    for (const record of await library.list(prefix)) {
      const path = location(record.path)
      if (path !== record.path) await library.set(record.id, { ...record, path })
    }
}

export function pathOf(path: string) {
  if (typeof path !== 'string' || !path.startsWith('/') || path.includes('\0'))
    throw Error('Нужен абсолютный путь')
  const parts = []
  for (const part of path.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return '/' + parts.join('/')
}
const within = (path: string, base: string) => path === base || path.startsWith(base + '/')
const localKey = (path: string) => path.slice(root.length) || '/'
// Follow intermediate directory links. The final component is the entry
// itself for rename/unlink, even when it is a link to another directory.
function entryKey(path: string) {
  const parts = localKey(path).split('/').slice(1)
  let prefix = ''
  for (const part of parts.slice(0, -1)) {
    prefix += '/' + part
    if (homeFS.entries.get(prefix)?.type === 'symlink') {
      prefix = homeFS.resolve(prefix)
      if (prefix === '/') prefix = ''
    }
  }
  return prefix + '/' + parts.at(-1)
}
function homeList(path: string) {
  const dir = homeFS.resolve(localKey(path))
  return homeFS.readdir(dir).map(({ name, type }) => {
    const key = (dir === '/' ? '' : dir) + '/' + name
    const link = type === 'symlink'
    let node = homeFS.lookup(key)
    if (link)
      try {
        node = homeFS.lookup(homeFS.resolve(key))
      } catch {}
    return {
      name,
      link,
      directory: node.type === 'dir',
      file: node.type === 'file',
      mode: node.mode,
      size: node.size,
      binary: assets.has(key.slice(1)),
    }
  })
}
export type DiskEntry = {
  name: string
  directory: boolean
  file?: boolean
  size?: number
  mode?: number
  link?: boolean
  binary?: boolean
}
type WatchEvent = { paths: string[]; source: string; move?: { from: string; to: string } }
async function list(input: string): Promise<DiskEntry[]> {
  const path = canonical(input)
  if (inPackages(path)) return packageList(path)
  if (readOnly(path)) return listLessons(path)
  if (within(path, root)) return homeList(path)
  if (linux) {
    const rows = await linux.list(path)
    if (path === '/mnt' && !rows.some((row) => row.name === 'hellcord'))
      rows.push({ name: 'hellcord', directory: true, mode: 0o555, file: false, link: false, size: 0 })
    return rows
  }
  const fs = await drive()
  const entries: DiskEntry[] = await Promise.all(
    (await fs.readdir(path)).map(async (name) => {
      const stat = await fs.stat(pathOf(path + '/' + name))
      return {
        name,
        directory: stat.isDirectory(),
        file: stat.isFile(),
        size: stat.size,
        mode: stat.mode,
      }
    }),
  )
  if (path === '/' && !entries.some((row) => row.name === packageRoot.slice(1)))
    entries.push({
      name: packageRoot.slice(1),
      directory: true,
      mode: 0o555,
      file: false,
      link: false,
      size: 0,
    })
  if (path === '/mnt')
    entries.push({ name: 'hellcord', directory: true, mode: 0o555, file: false, link: false, size: 0 })
  return entries
}
function readFile(input: string, encoding: 'utf8'): Promise<string>
function readFile(input: string): Promise<Uint8Array<ArrayBuffer>>
async function readFile(input: string, encoding?: 'utf8') {
  const path = canonical(input)
  let data
  if (inPackages(path)) data = packageBytes(path)
  else if (readOnly(path)) data = await readLesson(path)
  else if (within(path, root)) {
    const key = homeFS.resolve(localKey(path))
    data = await homeFS.open(key, {}).read(0, homeFS.getattr(key).size)
  } else if (linux) data = await linux.readFile(path)
  else data = await (await drive()).readFile(path)
  return encoding === 'utf8'
    ? new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data)
    : data
}
async function modify(
  input: string,
  data?: string | Blob | ArrayBuffer | Uint8Array,
  exclusive = false,
) {
  const path = canonical(input)
  if (readOnly(path))
    throw Error(
      inPackages(path)
        ? 'Пакеты доступны только для чтения'
        : 'Учебные материалы доступны только для чтения',
    )
  if (data instanceof Blob) data = new Uint8Array(await data.arrayBuffer())
  else if (ArrayBuffer.isView(data)) data = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  if ([root, desktop, '/'].includes(path) || within(path, root + '/.scope')) throw Error('Путь занят')
  if (within(path, root)) {
    const key = entryKey(path)
    checkSource(root + key)
    homeFS.as('disk', () => {
      if (data === undefined) {
        if (homeFS.entries.has(key)) throw Error('Это имя уже занято')
        homeFS.mkdirp(key)
      } else homeFS.put(key, data, exclusive)
    })
    await homeFS.flush()
    return
  }
  if (linux) return data === undefined ? linux.mkdir(path) : linux.writeFile(path, data, exclusive)
  const fs = await drive()
  if (data === undefined) await fs.mkdir(path)
  else {
    const stat = await fs.stat(path).catch((e) => {
      if (!(e instanceof Object && 'code' in e) || e.code !== 'ENOENT') throw e
    })
    if (stat && (exclusive || !stat.isFile())) throw Error('Путь занят')
    await fs.writeFile(path, typeof data === 'string' ? data : new Uint8Array(data))
  }
  await fs.flush()
}
export const protectedPath = (input: string) => {
  const path = canonical(input)
  return (
    path === root ||
    path === desktop ||
    within(path, root + '/.scope') ||
    !(within(path, root) || path.startsWith('/tmp/'))
  )
}
function checkSource(path: string) {
  if (readOnly(path))
    throw Error(
      inPackages(path)
        ? 'Пакеты доступны только для чтения'
        : 'Учебные материалы доступны только для чтения',
    )
  if (protectedPath(path)) throw Error('Нельзя изменить системную папку')
}
const parent = (path: string) => pathOf(path + '/..')
async function stat(path: string) {
  const item = (await list(parent(path))).find((item) => item.name === path.split('/').pop())
  if (!item) throw Error('Файл или папка не найдены')
  return item
}
async function remove(input: string, recursive = false) {
  const path = canonical(input)
  checkSource(path)
  const item = await stat(path)
  if (within(path, root)) {
    const key = entryKey(path)
    checkSource(root + key)
    homeFS.as('disk', () => homeFS.drop(key, recursive))
    return homeFS.flush()
  }
  if (linux)
    return item.directory && !item.link && !recursive ? linux.rmdir(path) : linux.remove(path, recursive)
  if (item.directory && !recursive && (await list(path)).length) throw Error('Папка не пуста')
  const fs = await drive()
  async function drop(path: string, dir: boolean) {
    if (!dir) return fs.unlink(path)
    for (const child of await list(path)) await drop(path + '/' + child.name, child.directory)
    await fs.rmdir(path)
  }
  await drop(path, item.directory)
  await fs.flush()
}
async function transfer(input: string, destination: string, move: boolean) {
  const from = canonical(input),
    to = canonical(destination)
  if (move) checkSource(from)
  checkSource(to)
  if (within(to, from)) throw Error('Нельзя поместить папку в саму себя')
  const item = await stat(from)
  if (!item.file && !item.directory && !item.link) throw Error('Выберите файл или папку')
  const name = to.split('/').pop()
  if ((await list(parent(to))).some((row) => row.name === name)) throw Error('Это имя уже занято')
  if (within(from, root) && within(to, root)) {
    const source = entryKey(from)
    const destination = entryKey(to)
    if (move) checkSource(root + source)
    checkSource(root + destination)
    homeFS.as('disk', () => homeFS[move ? 'rename' : 'copy'](source, destination))
    return homeFS.flush()
  }
  if (linux && !readOnly(from)) return linux.transfer(from, to, move)
  if (move && !within(from, root) && !within(to, root)) {
    const fs = await drive()
    await fs.rename(from, to)
    await fs.flush()
    return
  }
  // Cross-volume copy. Never remove the original until all writes succeed.
  async function copy(source: string, target: string, directory: boolean) {
    if (!directory) return modify(target, await readFile(source), true)
    await modify(target)
    for (const row of await list(source))
      await copy(source + '/' + row.name, target + '/' + row.name, row.directory)
  }
  await copy(from, to, item.directory)
  if (move) await remove(from, true)
}
function update<Args extends unknown[], Result>(fn: (...args: Args) => Promise<Result>) {
  return async (...args: Args) => {
    const result = await fn(...args)
    emit('disk', args[0])
    return result
  }
}
export const disk = Object.freeze({
  list,
  readFile,
  watch(input: string, listener: (event: WatchEvent) => void) {
    const base = canonical(input)
    if (!within(base, root)) throw Error('Наблюдение доступно внутри ' + root)
    const controller = new AbortController()
    on(
      'home-change',
      ({ paths, source, move }: WatchEvent) => {
        const changed = paths.filter((path) => within(path, base))
        if (changed.length) listener({ paths: changed, source, move })
      },
      controller.signal,
    )
    return () => controller.abort()
  },
  readOnly: (path: string) => readOnly(canonical(path)),
  writeFile: update(modify),
  mkdir: update((path: string) => modify(path)),
  remove: update(remove),
  copy: update((a: string, b: string) => transfer(a, b, false)),
  move: update(async (a: string, b: string) => {
    await transfer(a, b, true)
    emit('move-entry', { from: pathOf(a), to: pathOf(b) })
  }),
})
