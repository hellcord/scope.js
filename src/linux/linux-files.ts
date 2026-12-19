import type { KernelHandle, ExecOptions } from 'unkernel/web'
import { mountPackages } from '../runtime/package-volume.ts'
import migrateHome from './migrate-home.sh?raw'
import { homeFS, migrateVolume } from '../filesystem/workspace.ts'
import { read } from 'std:storage'

export const root = '/home/user'
const binary = { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 } as const

// Read the previous OPFS home before covering it with the mount. The original
// disk stays available for recovery. Never re-import it after a successful boot.
async function migrate(
  run: {
    (cmd: string, args: string[], options: typeof binary): Promise<Uint8Array>
    (cmd: string, args: string[]): Promise<string>
  },
  stage: typeof homeFS,
) {
  const state = (await run('sh', ['-ec', migrateHome])).trim()
  if (state === 'fresh') return
  const listing = await run('find', [
    '.',
    '-path',
    './.scope',
    '-prune',
    '-o',
    '-printf',
    '%P\\0%y\\0%m\\0%l\\0%i\\0%n\\0%T@\\0',
  ])
  const fields = listing.split('\0')
  const pending = new Set<string>(read('linux-pending', []))
  const removed = [...pending].filter((path) => path.endsWith('/'))
  const moved = new Map<string, string>(),
    links = new Map<string, string>()
  for (let i = 0; i + 6 < fields.length; i += 7) {
    const [key, type, mode, target, ino, count, mtime] = fields.slice(i, i + 7)
    if (
      !key ||
      removed.some((dir) => key.startsWith(dir)) ||
      pending.has(key) ||
      pending.has(key + '/') ||
      !['d', 'f', 'l'].includes(type)
    )
      continue
    const parent = key.slice(0, key.lastIndexOf('/') + 1)
    let path = (moved.get(parent) ?? '/' + parent) + key.slice(parent.length)
    const original = stage.entries.get(path)
    if (type === 'd' && original?.type === 'dir') {
      moved.set(key + '/', path + '/')
      continue
    }
    const data = type === 'f' ? await run('cat', ['--', './' + key], binary) : null
    if (original) {
      if (type === 'l' && original.target === target) continue
      if (type === 'f' && original.type === 'file' && data && original.size === data.length) {
        const old = await stage.open(path, {}).read(0, original.size)
        if (old.every((v, n) => v === data[n])) {
          if (count !== '1') links.set(ino, path)
          stage.setattr(path, { mode: parseInt(mode, 8), mtimeMs: Number(mtime) * 1000 })
          continue
        }
      }
      const base = path
      for (let n = 1; stage.entries.has(path); n++) path = base + '.linux-' + n
    }
    if (type === 'd') {
      stage.mkdir(path)
      moved.set(key + '/', path + '/')
    } else if (type === 'l') stage.symlink(path, target)
    else if (count !== '1' && links.has(ino)) stage.link(links.get(ino)!, path)
    else {
      stage.put(path, data!, true)
      if (count !== '1') links.set(ino, path)
    }
    stage.setattr(path, { mode: parseInt(mode, 8), mtimeMs: Number(mtime) * 1000 })
  }
}

// Only paths outside /home/user go through guest utilities.
export function createVolume(vm: KernelHandle) {
  function run(cmd: string, args: string[], options: typeof binary): Promise<Uint8Array>
  function run(cmd: string, args: string[], options?: Pick<ExecOptions, 'input'>): Promise<string>
  async function run(
    cmd: string,
    args: string[],
    options: typeof binary | Pick<ExecOptions, 'input'> = {},
  ) {
    const result =
      'encoding' in options
        ? await vm.exec(cmd, args, { cwd: root, ...binary })
        : await vm.exec(cmd, args, { cwd: root, ...options })
    if (result.exitCode !== 0)
      throw Error(
        (typeof result.stderr === 'string'
          ? result.stderr
          : new TextDecoder().decode(result.stderr)
        ).trim() || 'Ошибка ' + cmd,
      )
    return result.stdout
  }
  // The guest caches sizes for a second even with version 0. Notify the
  // guest VFS of host edits, including IN_ATTRIB for watchers. No data crosses.
  const changed = new Set<string>()
  let touching = Promise.resolve(),
    timer: ReturnType<typeof setTimeout> | undefined
  function notifyGuest(paths: Iterable<string>) {
    for (const path of paths) {
      if (homeFS.entries.has(path)) changed.add('.' + path)
      const parent = path.slice(0, path.lastIndexOf('/')) || '/'
      if (homeFS.entries.has(parent)) changed.add('.' + parent)
    }
    clearTimeout(timer)
    timer = setTimeout(() => settle().catch(() => {}), 40)
  }
  function settle() {
    if (!changed.size) return touching
    const paths = [...changed]
    changed.clear()
    touching = touching
      .catch(() => {})
      .then(async () => {
        for (let i = 0; i < paths.length; i += 100)
          await run('touch', ['-chm', '--', ...paths.slice(i, i + 100)]).catch(() => {})
      })
    return touching
  }
  async function initialize() {
    await migrateVolume('mounted-home-v1', (stage: typeof homeFS) => migrate(run, stage))
    localStorage.removeItem('scope:linux-pending')
    await homeFS.flush()
    await vm.mount(root, homeFS)
    await mountPackages(vm)
    homeFS.onHostChange = notifyGuest
    vm.exited.then(() => {
      clearTimeout(timer)
      if (homeFS.onHostChange === notifyGuest) homeFS.onHostChange = undefined
    })
  }
  return {
    initialize,
    settle,
    async watch(path: string, changed: () => void, signal: AbortSignal) {
      // Use cwd so a colon in a directory name cannot become part of the mask.
      // Do not subscribe to reads: listing the directory would trigger another scan.
      const watcher = await vm.spawn('/sbin/inotifyd', ['-', '.:cewDMymnduxo'], {
        cwd: path,
        signal,
      })
      const stop = () => watcher.kill('KILL')
      if (signal.aborted) return stop()
      signal.addEventListener('abort', stop, { once: true })
      try {
        changed()
        await watcher.output.pipeTo(new WritableStream({ write: () => changed() }))
        await watcher.ended
      } finally {
        signal.removeEventListener('abort', stop)
      }
    },
    async list(path: string) {
      const result = await run('find', [
        '-L',
        path,
        '-mindepth',
        '1',
        '-maxdepth',
        '1',
        '-printf',
        '%f\\0%y\\0%Y\\0%s\\0%m\\0',
      ])
      const values = result.split('\0'),
        rows = []
      for (let i = 0; i + 4 < values.length; i += 5) {
        const [name, type, target, size, mode] = values.slice(i, i + 5)
        rows.push({
          name,
          directory: type === 'd',
          file: type === 'f',
          link: target === 'l',
          size: Number(size),
          mode: parseInt(mode, 8),
        })
      }
      return rows
    },
    readFile: (path: string) => run('sh', ['-ec', 'test -f "$1" && cat -- "$1"', 'scope', path], binary),
    mkdir: (path: string) => run('mkdir', ['--', path]),
    writeFile: (path: string, data: string | Uint8Array | ArrayBuffer, exclusive?: boolean) =>
      run(
        'sh',
        [
          '-ec',
          'if ! test -f "$1" || test "$2" = create; then set -C; fi; cat > "$1"',
          'scope',
          path,
          exclusive ? 'create' : 'write',
        ],
        { input: typeof data === 'string' ? data : new Uint8Array(data) },
      ),
    remove: (path: string, recursive?: boolean) => run('rm', [...(recursive ? ['-r'] : []), '--', path]),
    rmdir: (path: string) => run('rmdir', ['--', path]),
    transfer: (from: string, to: string, move?: boolean) =>
      run('sh', [
        '-ec',
        '[ ! -e "$2" ] && [ ! -L "$2" ] || exit 1; ' +
          (move ? 'mv -T -- "$1" "$2"' : 'cp -aT -- "$1" "$2"'),
        'scope',
        from,
        to,
      ]),
  }
}
