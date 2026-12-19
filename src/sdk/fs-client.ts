export type FileData = string | Uint8Array | ArrayBuffer
export interface FileStat {
  size: number
  mode: number
  mtimeMs: number
  isFile(): boolean
  isDirectory(): boolean
}
export type FileRequest =
  | { op: 'readFile' | 'readdir' | 'stat' | 'exists'; path: string }
  | { op: 'writeFile' | 'appendFile'; path: string; data: FileData }
  | { op: 'mkdir' | 'rm'; path: string; recursive?: boolean; force?: boolean }
  | { op: 'rename' | 'copyFile'; path: string; dest: string }

export type FileAPI = ReturnType<typeof fsClient>

// Serialized into the isolated main and renderer documents.
export function fsClient(request: (data: FileRequest) => Promise<unknown>) {
  async function readFile(path: string): Promise<Uint8Array>
  async function readFile(path: string, encoding: 'utf8'): Promise<string>
  async function readFile(path: string, encoding?: 'utf8') {
    if (encoding !== undefined && encoding !== 'utf8') throw Error('Поддерживается только UTF-8')
    const bytes = (await request({ op: 'readFile', path })) as Uint8Array
    return encoding ? new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes) : bytes
  }
  const readText = (path: string) => readFile(path, 'utf8')
  const writeFile = (path: string, data: FileData) =>
    request({ op: 'writeFile', path, data }) as Promise<void>
  return Object.freeze({
    readFile,
    readText,
    async readJSON<T = unknown>(path: string): Promise<T> {
      return JSON.parse(await readText(path))
    },
    writeFile,
    async writeJSON(path: string, value: unknown, space?: number) {
      const text = JSON.stringify(value, null, space)
      if (text === undefined) throw Error('Значение нельзя записать в JSON')
      await writeFile(path, text)
    },
    appendFile: (path: string, data: FileData) =>
      request({ op: 'appendFile', path, data }) as Promise<void>,
    readdir: (path: string) => request({ op: 'readdir', path }) as Promise<string[]>,
    exists: (path: string) => request({ op: 'exists', path }) as Promise<boolean>,
    async stat(path: string): Promise<FileStat> {
      const { size, mode, mtimeMs } = (await request({ op: 'stat', path })) as FileStat
      return {
        size,
        mode,
        mtimeMs,
        isFile: () => (mode & 0xf000) === 0x8000,
        isDirectory: () => (mode & 0xf000) === 0x4000,
      }
    },
    mkdir: (path: string, options?: { recursive?: boolean }) =>
      request({ op: 'mkdir', path, recursive: options?.recursive }) as Promise<void>,
    rm: (path: string, options?: { recursive?: boolean; force?: boolean }) =>
      request({ op: 'rm', path, recursive: options?.recursive, force: options?.force }) as Promise<void>,
    rename: (path: string, dest: string) => request({ op: 'rename', path, dest }) as Promise<void>,
    copyFile: (path: string, dest: string) => request({ op: 'copyFile', path, dest }) as Promise<void>,
  })
}
