import type { FileAPI } from './fs-client.ts'
import type { LinuxAPI } from './linux'

export interface WindowOptions {
  title?: string
  width?: number
  height?: number
}

export interface AppWindow {
  readonly id: number
  readonly ready: Promise<void>
  readonly webContents: { send(channel: string, ...args: unknown[]): Promise<void> }
  loadFile(file: string, params?: unknown): Promise<void>
  setTitle(title: string): Promise<void>
  focus(): Promise<void>
  minimize(): Promise<void>
  close(): Promise<void>
  isDestroyed(): boolean
  on(event: 'closed', listener: () => void): this
}

export interface WindowConstructor {
  new (options?: WindowOptions): AppWindow
  getAllWindows(): AppWindow[]
}

export type IPCHandler<Args extends unknown[] = unknown[]> = (
  event: { sender: AppWindow },
  ...args: Args
) => unknown

export interface MainSDK {
  app: {
    /** Available to trusted shell controllers. */
    readonly signal?: AbortSignal
    whenReady(): Promise<void>
    quit(): Promise<void>
  }
  Window: WindowConstructor
  /** @deprecated Use Window. */
  BrowserWindow: WindowConstructor
  ipcMain: {
    handle<Args extends unknown[]>(channel: string, handler: IPCHandler<Args>): () => boolean
    removeHandler(channel: string): boolean
  }
  readonly fs: FileAPI
  readonly linux: LinuxAPI
}
