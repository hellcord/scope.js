export type { AppWindow, WindowOptions, IPCHandler } from '../api.ts'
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
} from '../linux.ts'

import type { MainSDK as Host } from '../api.ts'

export type MainSDK = Omit<Host, 'app'> & { app: Omit<Host['app'], 'signal'> }
export const app: MainSDK['app']
export const Window: MainSDK['Window']
export const ipcMain: MainSDK['ipcMain']
export const linux: MainSDK['linux']
