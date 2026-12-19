import { entryError, missingEntry } from './app-entry.ts'
import { publishCommands, validateCommands } from './app-commands.ts'
import { packageSource, bundleInfo, userApplications, systemPathChanges } from './package-volume.ts'
import { ask, approve } from 'app:dialogs'
import { catalog, register, unregister, serviceNames } from './catalog.ts'
import { library } from '../filesystem/storage.ts'
import {
  files,
  homeFS,
  allFolders,
  importProject,
  valid,
  migrateVolume,
} from '../filesystem/workspace.ts'
import { on, emit } from 'std:events'
import { read, save } from 'std:storage'
import { notify } from 'app:panel'
import { prepareProgram, type Program } from './package-runtime.ts'
import { migrateLocations, home } from '../filesystem/disk.ts'
import { capture, recent } from '../desktop/windows.ts'

function stopProgram(id: string) {
  for (const win of capture()) if (win.id === id) emit('control', ['close', win.key])
}

const reserved = new Set([
  'control',
  'spawn',
  'rc',
  'sync',
  'open',
  'constructor',
  'scope',
  'dialogs',
  ...Object.keys(serviceNames),
])
const template = packageSource('notes')
export function createLinuxExample() {
  return importProject(
    userApplications + 'runtimeinfo.app/',
    Object.entries(packageSource('runtime')),
  ).catch((error) => notify(error.message))
}
type Installed = Program & { dir: string }
const installed = new Map<string, Installed>()
function parse(source: Record<string, string>): Program {
  let manifest
  try {
    manifest = JSON.parse(source['manifest.json'])
  } catch {
    throw Error(missingEntry + '. Проверьте manifest.json.')
  }
  const error = entryError(manifest, (entry) =>
    Object.hasOwn(source, entry) ? source[entry] : undefined,
  )
  if (error) throw Error(error)
  const {
    id,
    title,
    icon,
    main,
    commands = {},
    entry = main,
    size = [540, 380],
    version = '1.0.0',
    menu = {},
  } = manifest
  if (
    typeof id !== 'string' ||
    !/^[a-z][a-z0-9_]*$/.test(id) ||
    id.startsWith('draft_') ||
    reserved.has(id)
  )
    throw Error('Задайте id из строчных латинских букв, цифр и _ с буквой в начале')
  if (typeof title !== 'string' || !title.trim() || typeof version !== 'string')
    throw Error('Проверьте название и версию пакета')
  if (!Array.isArray(size) || size.length !== 2 || !size.every((n) => Number.isSafeInteger(n) && n > 0))
    throw Error('Укажите ширину и высоту окна')
  validateCommands(commands, source)
  const object = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === 'object' && !Array.isArray(value)
  if (
    !object(menu) ||
    !Object.entries(menu).every(
      ([name, items]) =>
        name.trim() &&
        object(items) &&
        Object.keys(items).length &&
        Object.entries(items).every(
          ([label, command]) => label.trim() && typeof command === 'string' && command.trim(),
        ),
    )
  )
    throw Error('Проверьте раздел menu в manifest.json')
  return {
    id,
    title,
    icon: typeof icon === 'string' ? icon : id,
    main,
    commands,
    entry,
    version,
    size,
    source,
    menu: menu as Program['menu'],
  }
}
export function projectPackage(path: string) {
  let dir = path.slice(0, path.lastIndexOf('/') + 1)
  while (dir) {
    if (dir.endsWith('.app/')) return dir
    if (files.has(dir + 'manifest.json')) {
      try {
        if (JSON.parse(files.get(dir + 'manifest.json')!).id) return dir
      } catch {}
    }
    dir = dir.slice(0, dir.slice(0, -1).lastIndexOf('/') + 1)
  }
}
function collect(dir: string) {
  if (!dir || !dir.endsWith('/') || !valid(dir.slice(0, -1))) throw Error('Выберите папку программы')
  if (!files.has(dir + 'manifest.json')) throw Error(missingEntry + '. Не найден manifest.json.')
  const entries = [...files].filter(([p]) => p.startsWith(dir)).map(([p, v]) => [p.slice(dir.length), v])
  const pkg = parse(Object.fromEntries(entries))
  return { ...pkg, dir }
}
export async function createProgram() {
  const id = await ask('Идентификатор приложения', 'notebook', {
    accept: 'Далее',
    validate: (name) =>
      !/^[a-z][a-z0-9_]*$/.test(name)
        ? 'Начните с латинской буквы. Допустимы a–z, 0–9 и _.'
        : reserved.has(name) ||
            Object.hasOwn(catalog, name) ||
            allFolders().has(userApplications + name + '.app/')
          ? 'Это имя занято'
          : '',
  })
  if (!id) return
  const dir = userApplications + id + '.app/'
  if (Object.hasOwn(catalog, id) || allFolders().has(dir)) return notify('Выберите другое имя')
  const title = await ask('Название приложения', 'Мой блокнот')
  if (!title) return
  const source = {
    ...template,
    'manifest.json': JSON.stringify({ ...JSON.parse(template['manifest.json']), id, title }, null, 2),
  }
  try {
    parse(source)
  } catch (e) {
    return notify(e instanceof Error ? e.message : String(e))
  }
  return importProject(dir, Object.entries(source)).catch((e) =>
    notify(e instanceof Error ? e.message : String(e)),
  )
}
const personalBundle = /^apps\/[^/]+\.app\/$/
async function installLocation(pkg: Installed, previous?: Installed) {
  if (personalBundle.test(pkg.dir)) return pkg.dir
  const from = '/' + pkg.dir.slice(0, -1)
  if (from === '/apps' || homeFS.entries.get(from)?.type !== 'dir')
    throw Error('Выберите папку программы')
  const base = '/' + userApplications + pkg.id
  let target = base + '.app',
    replace: string | undefined
  // Keep the original project, binary assets, modes and empty folders intact.
  // Never overwrite local edits when installing from outside ~/apps.
  if (previous && personalBundle.test(previous.dir)) {
    const current = '/' + previous.dir.slice(0, -1)
    if (homeFS.entries.get(current)?.type === 'dir') {
      const paths = homeFS.tree(current).slice(1)
      const unchanged =
        paths.every((path) => {
          const node = homeFS.entries.get(path)
          if (node?.type === 'dir') return node.children.size > 0
          const file = path.slice(current.length + 1)
          return (
            Object.hasOwn(previous.source, file) && files.get(path.slice(1)) === previous.source[file]
          )
        }) && Object.keys(previous.source).every((file) => files.has(previous.dir + file))
      if (unchanged && !from.startsWith(current + '/')) {
        replace = current
      }
    }
  }
  for (let n = 2; homeFS.entries.has(target); n++) target = base + '-' + n + '.app'
  homeFS.mkdirp('/apps')
  homeFS.as('disk', () => {
    homeFS.copy(from, target)
    if (replace) {
      homeFS.drop(replace, true)
      homeFS.rename(target, replace)
      target = replace
    }
  })
  await homeFS.flush()
  return target.slice(1) + '/'
}

export async function installProgram(dir: string) {
  const pkg = collect(dir)
  if (Object.hasOwn(catalog, pkg.id) && !installed.has(pkg.id))
    throw Error('Для установки копии измените id в manifest.json')
  const run = await prepareProgram(pkg)
  const old = installed.get(pkg.id)
  if (
    old &&
    old.dir !== dir &&
    !(await approve('Заменить установленное приложение «' + old.title + '»?', 'Заменить'))
  )
    return
  await publishCommands(pkg, async () => {
    pkg.dir = await installLocation(pkg, old)
    await library.set('program/' + pkg.id, { source: pkg.source, dir: pkg.dir })
  })
  stopProgram(pkg.id)
  register(pkg, run)
  installed.set(pkg.id, pkg)
  emit('programs')
  notify('Установлено · ' + pkg.title)
  return pkg.id
}
async function preview(dir: string) {
  const pkg = bundleInfo(dir)?.id === 'runtimeinfo' ? parse(packageSource('runtime')) : collect(dir)
  pkg.id = 'draft_' + pkg.id
  pkg.title += ' · Просмотр'
  const run = await prepareProgram(pkg)
  stopProgram(pkg.id)
  register(pkg, run)
  emit('open', pkg.id)
}
export async function removeProgram(id: string) {
  if (
    !installed.has(id) ||
    !(await approve('Убрать приложение из меню?', 'Убрать', 'Исходники и данные сохранятся.'))
  )
    return
  await publishCommands({ id }, () => library.remove('program/' + id))
  stopProgram(id)
  installed.delete(id)
  unregister(id)
  emit('unpin-app', id)
  emit('programs')
}
export const programs = () =>
  [...installed.values()].map(({ id, dir, title, version }) => ({ id, dir, title, version }))
// Keep the move table in the same transaction as the inodes. On an
// interrupted upgrade, installed records can still recover their exact paths.
async function migrateAppFolders() {
  const marker = 'apps-v2'
  const moves = await migrateVolume(marker, (stage: typeof homeFS) => {
    stage.mkdirp('/apps')
    const moved: [string, string][] = []
    const old = stage.entries.get('/Applications')
    if (old?.type !== 'dir') return moved
    for (const path of [...old.children]) {
      if (!path.endsWith('.app') || stage.lookup(path).type !== 'dir') continue
      const base = '/apps/' + path.slice('/Applications/'.length, -4)
      let to = base + '.app'
      for (let n = 2; stage.entries.has(to); n++) to = base + '-' + n + '.app'
      stage.rename(path, to)
      moved.push([path.slice(1), to.slice(1)])
    }
    if (!old.children.size) stage.remove('/Applications', true)
    for (const [key, source] of files) {
      if (!key.startsWith('Desktop/') || !key.endsWith('.scope-link')) continue
      let link
      try {
        link = JSON.parse(source)
      } catch {
        continue
      }
      for (const field of ['folder', 'file']) {
        const value = link?.[field]
        if (typeof value !== 'string') continue
        const match = moved.find(([from]) => value === from || value.startsWith(from + '/'))
        if (!match) continue
        link[field] = match[1] + value.slice(match[0].length)
        stage.put('/' + key, JSON.stringify(link))
      }
    }
    return moved
  })
  if (!homeFS.entries.has('/apps')) {
    homeFS.mkdir('/apps')
    await homeFS.flush()
  }
  if (!read(marker, false) || !read('preact-paths', false)) {
    const locations = systemPathChanges()
    if (!homeFS.entries.has('/Applications')) locations.set(home + '/Applications', home + '/apps')
    for (const [from, to] of moves) {
      locations.set(from, to)
      locations.set(home + '/' + from, home + '/' + to)
    }
    await migrateLocations(locations)
    save(marker, true)
    save('preact-paths', true)
  }
  return new Map(moves)
}
export async function startPrograms() {
  const moved = await migrateAppFolders().catch((error) => {
    notify(error.message)
    return new Map<string, string>()
  })
  for (const spec of Object.values(catalog)) {
    if (spec.commands)
      await publishCommands({ ...spec, source: packageSource(spec.id) }).catch((e) =>
        notify(e instanceof Error ? e.message : String(e)),
      )
  }
  const notes = parse(template)
  register(notes, await prepareProgram(notes))
  if (Object.keys(notes.commands).length)
    await publishCommands(notes).catch((e) => notify(e instanceof Error ? e.message : String(e)))
  for (const { source, dir } of await library.list('program/').catch(() => [])) {
    try {
      const pkg = { ...parse(source), dir }
      if (Object.hasOwn(catalog, pkg.id)) continue
      const run = await prepareProgram(pkg)
      const next = moved.get(dir.slice(0, -1))
      if (next) {
        pkg.dir = next + '/'
        await library.set('program/' + pkg.id, { source, dir: pkg.dir })
      }
      if (!personalBundle.test(pkg.dir) && files.has(pkg.dir + 'manifest.json')) {
        pkg.dir = await installLocation(pkg)
        await library.set('program/' + pkg.id, { source, dir: pkg.dir })
      }
      await publishCommands(pkg).catch((e) => notify(e instanceof Error ? e.message : String(e)))
      register(pkg, run)
      installed.set(pkg.id, pkg)
    } catch (error) {
      console.warn(error)
    }
  }
  on('stopped', (key: string) => {
    const id = key.split(':')[0]
    if (id.startsWith('draft_') && !recent(id)) unregister(id)
  })
  on('open-local-app', ({ dir, id }) => {
    if (id && installed.get(id)?.dir === dir) emit('open', id)
    else emit('preview-package', dir)
  })
  on('run-bundle', (path: string) => {
    const bundle = bundleInfo(path)
    if (!bundle) return
    if (bundle.error) return notify(bundle.error)
    if (bundle.id === 'runtimeinfo')
      return preview(path).catch((e) => notify(e instanceof Error ? e.message : String(e)))
    if (bundle.id && Object.hasOwn(catalog, bundle.id)) emit('open', bundle.id)
  })
  on('install-package', (dir: string) =>
    installProgram(dir).catch((e) => notify(e instanceof Error ? e.message : String(e))),
  )
  on('preview-package', (dir: string) =>
    preview(dir).catch((e) => notify(e instanceof Error ? e.message : String(e))),
  )
}
