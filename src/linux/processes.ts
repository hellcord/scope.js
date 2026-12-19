import type { KernelHandle, CommandsOption, HostCommandContext } from 'unkernel/web'
import { names, serviceNames } from '../runtime/catalog.ts'
import { emit, on } from 'std:events'
import { notify } from 'app:panel'
import { downloadURL, fetchDownload } from '../shared/network.ts'
import { gateway } from './linux-machine.ts'

interface Task {
  pwd: string
  task: number
  pid?: number
  started?: boolean
  finish?: () => void
}
const processes = new Map<string, Task>()
let nextTask = 1,
  kernel: KernelHandle | null
export function listProcesses() {
  return [...processes].map(([id, { pid, task }]) => ({ id, app: id.split(':')[0], pid, task }))
}
export function terminate(id: string) {
  if (processes.has(id)) emit('terminated', id)
}
function update() {
  emit('processes', listProcesses())
}

// A command stays alive in Linux until the window closes. A signal in the
// opposite direction ends the matching window only, even after rapid reopens.
function windowCommand({ args: [id, task], signal, pid }: HostCommandContext) {
  const record = processes.get(id)
  if (!record || String(record.task) !== task || record.pid || signal.aborted) return 1
  record.pid = pid
  return new Promise<number>((resolve) => {
    record.finish = () => {
      signal.removeEventListener('abort', cancel)
      resolve(0)
    }
    function cancel() {
      if (processes.get(id) === record) terminate(id)
      resolve(0)
    }
    signal.addEventListener('abort', cancel, { once: true })
    update()
  })
}
async function start(id: string, record: Task) {
  if (!kernel || record.started) return
  record.started = true
  const vm = kernel
  try {
    const result = await vm.exec('scope-window', [id, String(record.task)], { cwd: record.pwd })
    if (vm === kernel && processes.get(id) === record && result.signal) terminate(id)
  } catch (error) {
    if (vm === kernel && processes.get(id) === record) notify(String(error))
  }
}
on('started', ({ id, pwd }) => {
  if (processes.has(id)) return
  const record = { task: nextTask++, pwd }
  processes.set(id, record)
  update()
  start(id, record)
})
on('stopped', (id: string) => {
  const record = processes.get(id)
  if (!record) return
  processes.delete(id)
  record.finish?.()
  update()
})

async function failure(stderr: HostCommandContext['stderr'], message: string) {
  const writer = stderr.getWriter()
  try {
    await writer.write(message + '\n')
  } finally {
    writer.releaseLock()
  }
  return 1
}
async function download({ args: [, value, output], cwd, signal, stderr, uid }: HostCommandContext) {
  if (!value) return failure(stderr, 'scope get <http(s)://url> [file]')
  const vm = kernel
  if (!vm) return failure(stderr, 'Linux недоступен')
  try {
    const url = downloadURL(value)
    const name = output || url.pathname.split('/').pop() || 'download'
    const options = { cwd, signal, user: uid }
    const result = gateway
      ? await vm.exec(
          'curl',
          [
            '--fail',
            '--location',
            '--globoff',
            '--proto',
            '=https,http',
            '--no-clobber',
            '--remove-on-error',
            '--output',
            name,
            '--url',
            url.href,
            '--write-out',
            '%{filename_effective}',
          ],
          options,
        )
      : await vm.exec(
          'sh',
          [
            '-ec',
            `
          saved=$1
          n=1
          while [ -e "$saved" ] || [ -L "$saved" ]; do
            saved="$1.$n"
            n=$((n+1))
          done
          set -C
          cat > "$saved"
          printf %s "$saved"
        `,
            'scope',
            name,
          ],
          {
            ...options,
            input: (await fetchDownload(value, signal, () => {})).data,
          },
        )
    if (result.exitCode !== 0)
      return failure(stderr, result.stderr.trim() || 'Не удалось сохранить файл')
    return 'Сохранено · ' + result.stdout + '\n'
  } catch (error) {
    return failure(stderr, error instanceof Error ? error.message : String(error))
  }
}

function scopeCommand(context: HostCommandContext) {
  const {
    args: [cmd, id, ...params],
    stderr,
    cwd,
  } = context
  switch (cmd) {
    case 'get':
      return download(context)
    case 'ps':
    case 'list':
      return (
        'PID     APP\n' +
        listProcesses()
          .map((p) => String(p.pid || '-').padEnd(8) + p.id + '\n')
          .join('')
      )
    case 'kill': {
      const match = listProcesses().find((p) => p.id === id || (p.pid && String(p.pid) === id))
      if (!match) return failure(stderr, 'Нет такого приложения: ' + id)
      terminate(match.id)
      return
    }
    case 'open':
    case 'start':
    case 'new': {
      if (!Object.hasOwn(names, id) && !Object.hasOwn(serviceNames, id))
        return failure(stderr, 'Неизвестное приложение: ' + id)
      const value = params.join(' ')
      emit('launch', {
        id,
        pwd: cwd,
        value,
        spawn: cmd === 'new' || (!value && ['editor', 'browser', 'terminal', 'files'].includes(id)),
      })
      return
    }
    case 'scene':
    case 'record':
    case 'min':
    case 'max':
    case 'close':
    case 'focus':
      emit('control', [cmd, id])
      return
    default:
      return (
        'scope open <app> [file|url] · scope new <app> · scope get <url> [file]\nscope ps · scope kill <app|pid> · scope scene <1-9> · scope record <on|off>\n' +
        [...Object.keys(names), ...Object.keys(serviceNames)].join(' ') +
        '\n'
      )
  }
}

export const commands: CommandsOption = {
  'scope-window': windowCommand,
  scope: scopeCommand,
  ...Object.fromEntries(
    Object.keys(names).map((id) => [
      id,
      (context: HostCommandContext) => scopeCommand({ ...context, args: ['open', id, ...context.args] }),
    ]),
  ),
}
export function attachProcesses(vm: KernelHandle | null) {
  kernel = vm
  for (const [id, record] of processes) {
    record.started = false
    record.pid = undefined
    if (vm) start(id, record)
  }
  update()
}
