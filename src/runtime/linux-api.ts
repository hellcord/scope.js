import { connectProcess } from '../linux/subprocess.ts'
import { inProcessGroup } from '../linux/process-group.ts'
import { boot, linux, root } from '../linux/linux.ts'
import { homeFS } from '../filesystem/workspace.ts'
import type { MainRequest } from './package-sdk.ts'
import type { Program } from './package-runtime.ts'
import { validateExecution } from '../sdk/linux.ts'

async function execute(
  pkg: Program,
  pwd: string,
  file: string,
  args: unknown[],
  signal: AbortSignal,
  options: MainRequest['options'],
  port?: MessagePort,
) {
  if (port !== undefined && !(port instanceof MessagePort)) throw Error('Неверный канал процесса')
  const packagePath = pkg.dir ? root + '/' + pkg.dir.slice(0, -1) : root
  const { cwd, timeoutMs, detached } = validateExecution(file, args, options, pwd, packagePath)
  const persistent = port && !detached && options?.timeoutMs === undefined
  const vm = await boot()
  if (!linux) throw Error('Linux остановлен')
  await Promise.all([homeFS.flush(), linux.settle()])
  signal.throwIfAborted()
  const owner = persistent
    ? signal
    : detached
      ? AbortSignal.timeout(timeoutMs)
      : AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
  const {
    stdout,
    stderr,
    exitCode,
    signal: exitSignal,
  } = await inProcessGroup(vm, owner, file, args as string[], async (program, argv) => {
    if (port) {
      const child = await vm.spawn(program, argv, { cwd, signal: owner, pty: false })
      return connectProcess(child, port)
    }
    return vm.exec(program, argv, { cwd, signal: owner, maxBuffer: 1024 * 1024 })
  })
  await homeFS.flush()
  return { stdout, stderr, exitCode, signal: exitSignal }
}

export async function runLinux(
  pkg: Program,
  pwd: string,
  signal: AbortSignal,
  { file, args, options, port }: Pick<MainRequest, 'file' | 'args' | 'options' | 'port'>,
) {
  signal.throwIfAborted()
  try {
    if (typeof file !== 'string' || !Array.isArray(args)) throw Error('Проверьте команду и аргументы')
    const result = await execute(pkg, pwd, file, args, signal, options, port)
    port?.postMessage({ exit: { exitCode: result.exitCode, signal: result.signal } })
    return result
  } finally {
    if (port instanceof MessagePort) port.close()
  }
}
