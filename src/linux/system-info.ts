import memoryScript from './memory.sh?raw'
import processScript from './processes.sh?raw'
import type { LinuxMemory, LinuxProcess, LinuxSystemInfo } from '../sdk/linux.ts'
import { boot } from './linux.ts'

async function read(script: string, signal: AbortSignal) {
  signal.throwIfAborted()
  const kernel = await boot()
  const { stdout, exitCode } = await kernel.exec('/bin/sh', ['-c', script], { signal })
  if (exitCode !== 0) throw Error('Не удалось прочитать данные Linux')
  return stdout.trim().split('\n')
}

function parseMemory(line: string): LinuxMemory {
  const [total, available] = line.split(' ').map(Number)
  if (!Number.isFinite(total) || !Number.isFinite(available)) throw Error('Нет данных о памяти Linux')
  return { total, available, used: total - available }
}

function parseProcesses(lines: string[]): LinuxProcess[] {
  const rows = []
  for (const line of lines) {
    const match = /^(\d+) (\d+) (\S) (\d+) (\d+) (.+)$/.exec(line)
    if (!match) continue
    const [, pid, uid, state, start, pages, name] = match
    rows.push({
      pid: Number(pid),
      uid: uid === '-' ? null : Number(uid),
      user: uid === '1000',
      start,
      state,
      name,
      memory: Number(pages) * 4,
    })
  }
  return rows
}

export async function list(signal: AbortSignal) {
  return parseProcesses(await read(processScript, signal))
}

export async function memory(signal: AbortSignal) {
  return parseMemory((await read(memoryScript, signal))[0])
}

// Monitor needs both readings on every refresh. Keep this to one guest call.
export async function snapshot(signal: AbortSignal): Promise<LinuxSystemInfo> {
  const [first, ...lines] = await read(memoryScript + '\n' + processScript, signal)
  return { processes: parseProcesses(lines), memory: parseMemory(first) }
}
