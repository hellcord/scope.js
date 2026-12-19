import type { KernelHandle, Pty } from 'unkernel/web'
import { CommandRegistry } from './commands.ts'
import { root, createVolume } from './linux-files.ts'
export { root }
import { inProcessGroup } from './process-group.ts'
import { startLinux, gateway } from './linux-machine.ts'
import { attachProcesses, commands } from './processes.ts'
import { homeFS } from '../filesystem/workspace.ts'
import { emit } from 'std:events'
import { notify } from 'app:panel'

export const appCommands = new CommandRegistry(notify)
export let linux: ReturnType<typeof createVolume> | undefined
let vm: KernelHandle | undefined, ready: Promise<KernelHandle> | undefined
const env = {
  // OSC 133 D reports completion. B runs when Readline accepts input, also after a resize.
  PS1: String.raw`\[\e[95m\]\w \[\e[36m\]❯ \[\e[0m\]`,
  PROMPT_COMMAND: String.raw`printf "\033]133;D;%d\007" "$?"; [[ $PS1 == *'\[\e]133;B\a\]' ]] || PS1+='\[\e]133;B\a\]'`,
  npm_config_prefer_offline: 'true',
  npm_config_update_notifier: 'false',
  npm_config_fetch_retries: '1',
  npm_config_fetch_retry_mintimeout: '1000',
  ...(gateway
    ? { SCOPE_WISP: '1' }
    : {
        npm_config_registry: 'http://npm.scope/',
        npm_config_audit: 'false',
        BUN_CONFIG_REGISTRY: 'http://bun.scope/',
      }),
}
export type RuntimeStatus = {
  state: 'idle' | 'loading' | 'ready' | 'error'
  message: string
  percent?: number
}
export let runtime: RuntimeStatus = { state: 'idle', message: 'Linux не запущен' }
function status(state: RuntimeStatus['state'], message: string, percent?: number) {
  runtime = { state, message, percent }
  emit('linux', runtime)
}
export function boot() {
  if (ready) return ready
  const attempt = Promise.resolve()
    .then(async () => {
      status('loading', 'Подготовка Linux…')
      vm = await startLinux(
        (message, percent) => status('loading', message, percent),
        commands,
        (error) => notify('Диск Linux · ' + error.message),
      )
      const instance = vm
      instance.exited.then(() => {
        if (vm !== instance) return
        linux = vm = ready = undefined
        attachProcesses(null)
        appCommands.connect(null)
        status('idle', 'Linux остановлен')
      })
      status('loading', 'Подключение диска…')
      const drive = createVolume(instance)
      await drive.initialize()
      if (vm !== instance) throw Error('Linux остановлен')
      linux = drive
      await appCommands.connect(instance)
      if (vm !== instance) throw Error('Linux остановлен')
      attachProcesses(instance)
      status('ready', 'Linux запущен')
      return instance
    })
    .catch((error) => {
      // A previous boot must never stop its successor after a VM exit.
      if (ready !== attempt) throw error
      const failed = vm
      linux = ready = vm = undefined
      failed?.stop()
      status('error', error.message)
      throw error
    })
  ready = attempt
  return ready
}

export async function runShell(
  terminal: { cols: number; rows: number },
  signal: AbortSignal,
  attach: (pty: Pty, sync: () => Promise<void>) => Promise<number | undefined>,
  cwd = root,
) {
  const kernel = await boot()
  const drive = linux
  if (!drive) throw Error('Linux остановлен')
  await Promise.all([homeFS.flush(), drive.settle()])
  if (signal.aborted) return
  return inProcessGroup(kernel, signal, 'bash', ['-i'], async (program, argv) => {
    const pty = await kernel.spawn(program, argv, {
      env,
      cwd,
      signal,
      cols: terminal.cols,
      rows: terminal.rows,
    })
    try {
      return await attach(pty, async () => {
        await Promise.all([homeFS.flush(), drive.settle()])
      })
    } finally {
      await homeFS.flush()
    }
  })
}
// vsock only reaches the guest's loopback, even when its external network is off.
export async function linuxRequest({
  port,
  path,
  method = 'GET',
  payload,
  headers = {},
}: {
  port: number
  path: string
  method?: string
  payload?: ArrayBuffer | null
  headers?: Record<string, string>
}) {
  if (
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    !path.startsWith('/') ||
    !/^\w+$/.test(method) ||
    /[\r\n\0]/.test(path)
  )
    throw Error('Проверьте адрес и метод запроса')
  const kernel = await boot()
  await homeFS.flush()
  const forwarded: Record<string, string> = {}
  for (const name of [
    'accept',
    'content-type',
    'authorization',
    'cookie',
    'origin',
    'referer',
    'user-agent',
  ]) {
    if (headers[name] && !/[\r\n\0]/.test(headers[name])) forwarded[name] = headers[name]
  }
  try {
    const response = await kernel.fetch('http://127.0.0.1:' + port + path, {
      method,
      headers: forwarded,
      body: payload?.byteLength ? new Uint8Array(payload) : undefined,
      signal: AbortSignal.timeout(15000),
    })
    return {
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: new Uint8Array(await response.arrayBuffer()),
    }
  } catch (error) {
    console.warn('localhost:' + port, String(error))
    return {
      status: 502,
      type: 'text/plain; charset=utf-8',
      body:
        'Нет ответа от localhost:' + port + '. Запустите HTTP-сервер в терминале или проверьте порт.',
    }
  }
}
