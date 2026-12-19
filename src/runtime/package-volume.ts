import { applicationInfo } from './app-entry.ts'
// One build-time snapshot for Explorer, the SDK and the guest's read-only 9P mount.
// No path supplied by a guest or an installed app is resolved on the host.
export const packageRoot = '/apps'
export const userApplications = 'apps/'
export const inPackages = (path: string) => path === packageRoot || path.startsWith(packageRoot + '/')
const sources = import.meta.glob<string>('../../apps/**/*', {
  query: '?raw',
  import: 'default',
  eager: true,
})
interface SourceTree {
  [key: string]: SourceTree | string
}
const tree: SourceTree = Object.create(null)
const encoder = new TextEncoder()
for (const [path, content] of Object.entries(sources)) {
  const parts = path.slice('../../apps/'.length).split('/')
  const name = parts.pop()!
  let dir = tree
  for (const part of parts) {
    const next = (dir[part] ??= Object.create(null))
    if (typeof next === 'string') throw Error('Конфликт имён приложений')
    dir = next
  }
  dir[name] = content
}

// Only rewrite shipped files. A user's .app may still use JavaScript.
export function systemPathChanges() {
  const paths = new Map<string, string>()
  for (const root of ['/applications', '/packages']) paths.set(root, packageRoot)
  for (const name of Object.keys(sources)) {
    if (!/\.([jt]sx|ts)$/.test(name)) continue
    const relative = name.slice('../../apps'.length)
    const previous = new Set([relative.replace(/\.ts(x?)$/, '.js$1')])
    if (relative.endsWith('x')) {
      previous.add(relative.slice(0, -1))
      previous.add(relative.replace(/\.[jt]sx$/, '.js'))
    }
    for (const old of previous) {
      if (Object.hasOwn(sources, '../../apps' + old)) continue
      for (const root of ['/applications', '/packages', packageRoot])
        paths.set(root + old, packageRoot + relative)
    }
  }
  paths.set('/apps/notes.app/index.html', '/apps/notes.app/renderer.jsx')
  paths.set('/apps/runtime.app/index.html', '/apps/runtime.app/panel.jsx')
  return paths
}

function lookup(path: string) {
  let node: SourceTree | string = tree
  if (path === packageRoot) return node
  if (!inPackages(path)) throw Error('Неверный путь к пакету')
  for (const part of path.slice(packageRoot.length + 1).split('/')) {
    if (typeof node === 'string' || !Object.hasOwn(node, part)) throw Error('Путь не найден · ' + path)
    node = node[part]
  }
  return node
}

const bundles = new Map<string, ReturnType<typeof applicationInfo>>()
for (const name of Object.keys(tree)) {
  if (name.endsWith('.app'))
    bundles.set(
      name,
      applicationInfo(name, (entry) => sources['../../apps/' + name + '/' + entry]),
    )
}
export function bundleInfo(path: string) {
  if (inPackages(path)) return bundles.get(path.split('/')[2])
}
export function packageList(path: string) {
  const dir = lookup(path)
  if (typeof dir === 'string') throw Error('Это файл')
  return Object.entries(dir).map(([name, value]) => {
    const file = typeof value === 'string'
    return {
      name,
      file,
      directory: !file,
      size: file ? encoder.encode(value).length : 0,
      mode: file ? 0o444 : 0o555,
    }
  })
}
export function packageBytes(path: string) {
  const file = lookup(path)
  if (typeof file !== 'string') throw Error('Это каталог')
  return encoder.encode(file)
}
export function packageSource(name: string) {
  const prefix = '../../apps/' + name + '.app/'
  return Object.fromEntries(
    Object.entries(sources)
      .filter(([path]) => path.startsWith(prefix))
      .map(([path, code]) => [path.slice(prefix.length), code]),
  )
}
export function mountPackages(vm: import('unkernel/web').KernelHandle) {
  return vm.mount(packageRoot, tree, { readOnly: true })
}
