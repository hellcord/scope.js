import type { LinuxAPI } from './linux.ts'
export type {
  ChildProcess,
  ProcessExit,
  ProcessSignal,
  LinuxProcess,
  LinuxMemory,
  ExecError,
  ExecResponse,
  ExecResult,
  LinuxOptions as ExecOptions,
} from './linux.ts'

// Each application frame has its own SDK and process lifetime.
export const { exec, spawn, pwd, cd, list, kill, which, memory, isExecError } = (
  window as Window & { scopeApp?: { linux: LinuxAPI } }
).scopeApp!.linux
