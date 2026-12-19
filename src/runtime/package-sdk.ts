import type { fsClient, FileRequest } from '../sdk/fs-client.ts'
import type { MainSDK, AppWindow, IPCHandler, WindowOptions } from '../sdk/api'
import type { LinuxOptions, LinuxResult, linuxClient } from '../sdk/linux'

export interface MainRequest {
  action:
    | 'api'
    | 'cd'
    | 'fs'
    | 'list'
    | 'memory'
    | 'quit'
    | 'error'
    | 'exec'
    | 'create'
    | 'load'
    | 'title'
    | 'send'
    | 'focus'
    | 'close'
    | 'min'
  provider?: string
  method?: string
  fs?: FileRequest
  id?: number
  port?: MessagePort
  options?: WindowOptions & LinuxOptions
  title?: string
  file?: string
  args?: unknown[]
  params?: unknown
  channel?: string
  message?: unknown
}
type MainReply =
  | { event: 'pwd'; path: string }
  | { event: 'closed'; id: number }
  | { event: 'invoke'; id: number; channel: string; args: unknown[] }
  | { seq: number; error?: string; result?: unknown }
interface LocalBridge {
  signal: AbortSignal
  handle(request: MainRequest): Promise<unknown>
  connect(port: { postMessage(data: MainReply, ports?: MessagePort[]): void }): void
}
// Serialized into the isolated main document. No imports or host globals here.
export function mainSDK(
  token: string | null,
  local: LocalBridge | undefined,
  createLinux: typeof linuxClient,
  createFS: typeof fsClient,
  pwd: string,
): MainSDK | undefined {
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>()
  const windows = new Map<number, Window>()
  const handlers = new Map<string, IPCHandler>()
  let seq = 0,
    next = 0
  function request<T = void>(
    action: MainRequest['action'],
    data: Omit<MainRequest, 'action'> = {},
  ): Promise<T> {
    if (local?.signal.aborted) return Promise.reject(Error('Приложение завершено'))
    if (local) return local.handle({ action, ...data }) as Promise<T>
    return new Promise((resolve, reject) => {
      const key = ++seq
      host.postMessage({ action, seq: key, ...data }, data.port ? [data.port] : [])
      pending.set(key, { resolve: (value) => resolve(value as T), reject })
    })
  }
  class Window {
    readonly id: number
    readonly listeners: Set<() => void>
    readonly webContents: AppWindow['webContents']
    readonly ready: Promise<void>
    constructor(options: WindowOptions = {}) {
      this.id = ++next
      this.listeners = new Set()
      this.webContents = {
        send: (channel, ...args) => request('send', { id: this.id, channel, args }),
      }
      windows.set(this.id, this)
      this.ready = request('create', { id: this.id, options }).catch((error) => {
        windows.delete(this.id)
        throw error
      })
    }
    static getAllWindows() {
      return [...windows.values()]
    }
    async loadFile(file: string, params: unknown = {}) {
      if (!local) await this.ready
      return request('load', { id: this.id, file, params })
    }
    setTitle(title: string) {
      return request('title', { id: this.id, title })
    }
    focus() {
      return request('focus', { id: this.id })
    }
    minimize() {
      return request('min', { id: this.id })
    }
    close() {
      return request('close', { id: this.id })
    }
    isDestroyed() {
      return !windows.has(this.id)
    }
    on(event: 'closed', fn: () => void) {
      if (event !== 'closed') throw Error('Unsupported window event')
      this.listeners.add(fn)
      return this
    }
  }
  const receive = async ({ data, ports }: Pick<MessageEvent<MainReply>, 'data' | 'ports'>) => {
    if ('seq' in data) {
      const op = pending.get(data.seq)
      pending.delete(data.seq)
      if (data.error) op?.reject(Error(data.error))
      else op?.resolve(data.result)
      return
    }
    if (data.event === 'pwd') {
      pwd = data.path
      return
    }
    if (data.event === 'closed') {
      const win = windows.get(data.id)
      windows.delete(data.id)
      for (const listener of win?.listeners || []) listener()
      return
    }
    if (data.event === 'invoke') {
      const reply = ports[0]
      try {
        const handler = handlers.get(data.channel)
        const sender = windows.get(data.id)
        if (!handler || !sender) throw Error('Нет обработчика IPC · ' + data.channel)
        const result = await handler({ sender }, ...data.args)
        reply.postMessage({ result })
      } catch (error) {
        reply.postMessage({ error: String(error) })
      } finally {
        reply.close()
      }
      return
    }
  }
  const sdk = Object.freeze<MainSDK>({
    app: { signal: local?.signal, whenReady: () => Promise.resolve(), quit: () => request('quit') },
    Window,
    BrowserWindow: Window, // Packages saved before the Window API.
    ipcMain: {
      handle(channel, handler) {
        if (handlers.has(channel)) throw Error('Duplicate IPC handler')
        handlers.set(channel, handler as IPCHandler)
        return () => handlers.get(channel) === handler && handlers.delete(channel)
      },
      removeHandler: (channel) => handlers.delete(channel),
    },
    fs: createFS((fs) => request('fs', { fs })),
    linux: createLinux(
      (data) => request<LinuxResult>('exec', data),
      () => request('list'),
      () => request('memory'),
      () => pwd,
      (file) => request('cd', { file }),
    ),
  })
  if (local) {
    // Dispatch local UI actions before the next key event. Replies stay async.
    local.connect({
      postMessage(data, ports = []) {
        if (!local.signal.aborted) receive({ data, ports })
      },
    })
    return sdk
  }
  const { port1: host, port2 } = new MessageChannel()
  host.onmessage = receive
  window.scopeApp = Object.freeze({
    ...sdk,
    invokeApp: (provider: string, method: string, args: unknown[]) =>
      request('api', { provider, method, args }),
  })
  const report = (error: unknown) => host.postMessage({ action: 'error', message: String(error) })
  addEventListener('error', (event) => report(event.message || 'Ошибка загрузки main'))
  addEventListener('unhandledrejection', (event) => report(event.reason))
  parent.postMessage(token, '*', [port2])
}
