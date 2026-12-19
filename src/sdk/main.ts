import type { MainSDK } from './api.ts'
export type { MainSDK, AppWindow, WindowOptions, IPCHandler } from './api.ts'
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
export type Bindings = MainSDK & {
  /** Only provided to the original system app, never to an installed copy. */
  desktop?: {
    emit(key: string, value: string): void
    on(key: string, fn: () => void, signal: AbortSignal): void
    notify(message: string): void
  }
}
export const { Window, ipcMain, app, linux, desktop } = (
  window as globalThis.Window & { scopeApp?: unknown }
).scopeApp as Bindings
