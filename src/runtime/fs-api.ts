import { homeFS } from '../filesystem/workspace.ts'
import { boot, linux } from '../linux/linux.ts'
import type { FileRequest } from '../sdk/fs-client.ts'

function filePath(path: unknown) {
  if (typeof path !== 'string' || !path || path.includes('\0')) throw Error('Неверный путь к файлу')
  return path.startsWith('/') ? path : './' + path
}

// All paths and bytes come from the app. Keep them out of the shell source.
export async function runFS(pwd: string, signal: AbortSignal, data: FileRequest) {
  signal.throwIfAborted()
  const resolve = (input: unknown) => {
    const path = filePath(input)
    return path.startsWith('/') ? path : pwd + '/' + path.slice(2)
  }
  const path = resolve(data.path)
  const vm = await boot()
  await Promise.all([homeFS.flush(), linux?.settle()])
  const owner = AbortSignal.any([signal, AbortSignal.timeout(30000)])
  const decoder = new TextDecoder()
  async function run(file: string, args: string[], input?: Uint8Array) {
    owner.throwIfAborted()
    const result = await vm.exec(file, args, {
      cwd: '/',
      signal: owner,
      encoding: 'buffer',
      maxBuffer: 256 * 1024 * 1024,
      input,
    })
    if (result.exitCode !== 0)
      throw Error(decoder.decode(result.stderr).trim() || 'Ошибка ' + data.op + ' · ' + path)
    return result.stdout
  }
  switch (data.op) {
    case 'readFile':
      return run('cat', ['--', path])
    case 'readdir':
      return decoder
        .decode(await run('find', [path + '/', '-mindepth', '1', '-maxdepth', '1', '-printf', '%f\\0']))
        .split('\0')
        .filter(Boolean)
    case 'exists':
      return (
        decoder.decode(await run('sh', ['-c', 'if [ -e "$1" ]; then printf y; fi', 'exists', path])) ===
        'y'
      )
    case 'stat': {
      const [size, mode, modified] = decoder
        .decode(await run('stat', ['-L', '-c', '%s %f %Y', '--', path]))
        .trim()
        .split(' ')
      return { size: Number(size), mode: parseInt(mode, 16), mtimeMs: Number(modified) * 1000 }
    }
    case 'appendFile':
    case 'writeFile': {
      const bytes =
        typeof data.data === 'string'
          ? new TextEncoder().encode(data.data)
          : data.data instanceof ArrayBuffer
            ? new Uint8Array(data.data)
            : data.data
      if (!(bytes instanceof Uint8Array)) throw Error('Ожидается строка или байты')
      await run(
        'sh',
        ['-ec', data.op === 'appendFile' ? 'cat >> "$1"' : 'cat > "$1"', 'write', path],
        bytes,
      )
      break
    }
    case 'mkdir':
      await run('mkdir', [...(data.recursive === true ? ['-p'] : []), '--', path])
      break
    case 'rm':
      await run('rm', [
        ...(data.recursive === true ? ['-r'] : []),
        ...(data.force === true ? ['-f'] : []),
        '--',
        path,
      ])
      break
    case 'copyFile':
    case 'rename':
      await run(data.op === 'rename' ? 'mv' : 'cp', ['-T', '--', path, resolve(data.dest)])
      break
    default:
      throw Error('Неизвестная операция с файлами')
  }
  await homeFS.flush()
}

// The host owns the instance path. Each iframe keeps a synchronous local copy.
export class WorkingDirectory extends EventTarget {
  constructor(public path: string) {
    super()
  }
  private pending = Promise.resolve()
  change(path: string, signal: AbortSignal) {
    const next = this.pending.then(async () => {
      const target = filePath(path)
      signal.throwIfAborted()
      const vm = await boot()
      await Promise.all([homeFS.flush(), linux?.settle()])
      signal.throwIfAborted()
      // The guest changes directory as the normal user before executing pwd.
      const cwd = target.startsWith('/') ? target : this.path + '/' + target
      const result = await vm.exec('/bin/pwd', ['-P'], { cwd, signal })
      signal.throwIfAborted()
      if (result.exitCode !== 0 || !result.stdout.startsWith('/'))
        throw Error(result.stderr.trim() || 'Не удалось перейти в каталог')
      this.path = result.stdout.replace(/\n$/, '')
      this.dispatchEvent(new Event('change'))
    })
    this.pending = next.catch(() => {})
    return next
  }
  subscribe(send: (path: string) => void, signal: AbortSignal) {
    this.addEventListener('change', () => send(this.path), { signal })
  }
}
