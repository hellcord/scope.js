import { canonical, projectPath } from 'std:disk'
import { readDocument } from './documents.ts'
import { files } from 'std:workspace'
import { getWindow, launch, type ShellWindow } from 'std:windows'

interface OpenOptions {
  target?: ShellWindow
  spawn?: boolean
  pwd?: string
  range?: { start: number; end: number }
}

export async function open(path: string, { spawn, pwd, range, target }: OpenOptions = {}) {
  const full = canonical(path)
  const key = projectPath(full)
  if (key === null) await readDocument(full)
  else if (!files.has(key)) throw Error('Не удалось открыть файл · ' + path)
  if (target) {
    if (target.id === 'editor' && getWindow(target.key) === target) target.app.openFile?.(key ?? full)
    return
  }
  const editor = launch('editor', { spawn, pwd })
  editor.openFile(key ?? full)
  if (range) editor.select(range)
}

export function connect() {
  return { open: (path: string) => open(path) }
}
