import type { HostCommand, HostCommandContext } from 'unkernel/web'
import { names } from './catalog.ts'
import { documentFor } from './package-frame.ts'
import { emit } from 'std:events'
import { appCommands } from '../linux/linux.ts'

const reserved = new Set([...Object.keys(names), 'scope', 'scope-window'])
// Serialized into the same opaque origin and CSP as the package main module.
type CommandContext = Pick<HostCommandContext, 'name' | 'args' | 'cwd'>
function commandSDK(token: string, context: CommandContext) {
  let launch: { value: string; spawn: boolean } | undefined
  const send = (result: unknown, error?: string) =>
    parent.postMessage({ token, result, error, launch }, '*')
  const fail = (error: unknown) =>
    send(null, error instanceof Error ? error.message : String(error || 'Ошибка команды'))
  addEventListener('error', (event) => fail(event.message))
  addEventListener('unhandledrejection', (event) => fail(event.reason))
  window.scopeApp = async (
    run: (options: CommandContext & { open(value?: string, spawn?: boolean): void }) => unknown,
  ) => {
    try {
      const open = (value = '', spawn = false) => {
        launch = { value, spawn }
      }
      send(await run({ ...context, open }))
    } catch (error) {
      fail(error)
    }
  }
}

function execute(
  render: Awaited<ReturnType<typeof documentFor>>,
  id: string,
  { name, args, cwd, signal }: HostCommandContext,
) {
  return new Promise<string | number | void>((resolve, reject) => {
    signal.throwIfAborted()
    const frame = document.createElement('iframe')
    frame.hidden = true
    frame.sandbox = 'allow-scripts'
    const token = crypto.randomUUID()
    frame.srcdoc = render(token, { name, args, cwd })
    const lifetime = AbortSignal.any([signal, AbortSignal.timeout(10000)])
    function cleanup() {
      window.removeEventListener('message', receive)
      lifetime.removeEventListener('abort', cancel)
      frame.remove()
    }
    function cancel() {
      cleanup()
      reject(Error('Команда прервана · ' + name))
    }
    function receive(event: MessageEvent) {
      if (event.source !== frame.contentWindow || event.data?.token !== token) return
      cleanup()
      const { result, error, launch } = event.data
      if (error) return reject(Error(String(error)))
      if (
        result !== undefined &&
        typeof result !== 'string' &&
        !(Number.isInteger(result) && result >= 0 && result <= 255)
      )
        return reject(Error('Верните строку или код выхода от 0 до 255'))
      if (launch && typeof launch.value === 'string')
        emit('launch', { id, pwd: cwd, value: launch.value, spawn: launch.spawn === true })
      resolve(result)
    }
    lifetime.addEventListener('abort', cancel, { once: true })
    window.addEventListener('message', receive)
    document.body.append(frame)
  })
}

export function validateCommands(
  commands: unknown,
  source: Record<string, string>,
): asserts commands is Record<string, string> {
  if (!commands || typeof commands !== 'object' || Array.isArray(commands))
    throw Error('Проверьте commands в manifest.json')
  for (const [name, entry] of Object.entries(commands)) {
    if (!/^[a-z][a-z0-9_-]{0,62}$/.test(name) || reserved.has(name))
      throw Error('Недопустимое или занятое имя команды · ' + name)
    if (
      typeof entry !== 'string' ||
      !/\.(?:m?js|ts)$/.test(entry) ||
      !Object.hasOwn(source, entry) ||
      entry.split('/').some((part) => !part || part === '..' || part === '.')
    )
      throw Error('Не найден JS-модуль команды · ' + name)
  }
}

export async function publishCommands(
  {
    id,
    source = {},
    commands = {},
  }: { id: string; source?: Record<string, string>; commands?: Record<string, string> },
  persist = async () => {},
) {
  validateCommands(commands, source)
  const next = new Map<string, HostCommand>()
  for (const [name, entry] of Object.entries(commands)) {
    const render = await documentFor({ source, entry }, commandSDK, 'await scopeApp(program.default)')
    next.set(name, (ctx) => execute(render, id, ctx))
  }
  return appCommands.replace(id, next, persist)
}
