import type { FileAPI } from './fs-client.ts'
import type { LinuxAPI } from './linux.ts'
export type {
  LinuxProcess,
  LinuxSystemInfo,
  LinuxAPI,
  LinuxOptions,
  LinuxResult,
  ExecResponse,
  ExecResult,
  ExecError,
  ChildProcess,
  ProcessExit,
} from './linux.ts'

export interface RendererAPI {
  readonly fs: FileAPI
  readonly linux: LinuxAPI
  ipcRenderer: {
    invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T>
    on<Args extends unknown[]>(
      channel: string,
      listener: (event: object, ...args: Args) => void,
    ): () => boolean
  }
  dialogs: Pick<typeof import('./public/apps/dialogs'), 'ask' | 'approve' | 'details'>
  load<T = unknown>(): T | undefined
  save(data: unknown): Promise<void>
  onCommand(listener: (command: string) => void): () => boolean
  params: unknown
}
export type WindowProps<P = unknown> = Omit<RendererAPI, 'params'> & { params: P; signal: AbortSignal }
export const { linux, ipcRenderer, dialogs, load, save, onCommand, params } = (
  window as Window & { scopeApp?: unknown }
).scopeApp as RendererAPI
