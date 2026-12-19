/** Main modules and application windows. Commands always run inside the guest Linux VM. */
export interface LinuxOptions {
  /** Absolute guest path, or '.' for the package directory. Defaults to the application working directory. */
  cwd?: string
  /** 1–30000 ms. Defaults to 30 s for execFile and detached jobs. Attached spawn has no default timeout. */
  timeoutMs?: number
  /** Continue running after the owner closes. The execution timeout still applies. */
  detached?: boolean
}

export interface LinuxResult {
  stdout: string
  stderr: string
  exitCode: number | null
  signal: number | null
}

export interface ExecError extends Error, LinuxResult {
  readonly kind: 'request' | 'exit' | 'json'
}

interface ExecReaders {
  /** Reject on a non-zero exit or a signal, retaining stderr and exit details. */
  check(): Promise<ExecResult>
  text(): Promise<string>
  lines(): Promise<string[]>
  json<T = unknown>(): Promise<T>
}
export interface ExecResult extends LinuxResult, ExecReaders {
  readonly ok: boolean
}
export interface ExecResponse extends Promise<ExecResult>, ExecReaders {}

export type ProcessExit = Pick<LinuxResult, 'exitCode' | 'signal'> & { error?: string }
interface Output {
  on(event: 'data', listener: (chunk: string) => void): this
  off(event: 'data', listener: (chunk: string) => void): this
}
export interface ChildProcess {
  readonly pid: number
  readonly stdin: { write(text: string): void; end(text?: string): void }
  readonly stdout: Output
  readonly stderr: Output
  readonly exited: Promise<ProcessExit>
  on(event: 'exit', listener: (code: number | null, signal: number | null) => void): this
  kill(signal?: 'SIGTERM' | 'SIGKILL'): boolean
}

export interface LinuxProcess {
  pid: number
  name: string
  state: string
  uid: number | null
  /** Belongs to the desktop user (UID 1000). */
  user: boolean
  start: string
  /** Resident memory in KiB. */
  memory: number
}
/** All values are in KiB. */
export interface LinuxMemory {
  total: number
  available: number
  used: number
}
export interface LinuxSystemInfo {
  processes: LinuxProcess[]
  memory: LinuxMemory
}
export type ProcessSignal = 'SIGTERM' | 'SIGKILL' | 'SIGINT' | 'SIGSTOP' | 'SIGCONT'

export interface LinuxAPI {
  pwd(): string
  /** Validate and change the working directory of this instance. */
  cd(path: string): Promise<void>
  list(): Promise<LinuxProcess[]>
  which(name: string): Promise<string | null>
  /** Pass a snapshot row to check its start time before sending a signal. */
  kill(target: LinuxProcess | number, signal?: ProcessSignal): Promise<void>
  memory(): Promise<LinuxMemory>
  /** Run the named program with literal arguments. No shell expansion. */
  exec(file: string, args?: string[], options?: LinuxOptions): ExecResponse
  execFile: LinuxAPI['exec']
  execAsync: LinuxAPI['exec']
  isExecError(error: unknown): error is ExecError
  text(file: string, args?: string[], options?: LinuxOptions): Promise<string>
  json<T = unknown>(file: string, args?: string[], options?: LinuxOptions): Promise<T>
  readJSON<T = unknown>(path: string): Promise<T>
  spawn(file: string, args?: string[], options?: LinuxOptions): Promise<ChildProcess>
  readText(path: string): Promise<string>
  readDir(path: string): Promise<string[]>
}

function argument(value: unknown): value is string {
  return typeof value === 'string' && !/[\0\u202a-\u202e\u2066-\u2069]/.test(value)
}

export interface LinuxRequest {
  file: string
  args: string[]
  options?: LinuxOptions
  port?: MessagePort
}
export type LinuxTransport = (data: LinuxRequest) => Promise<LinuxResult>

// Serialized into both sandbox bootstraps. Keep this function self-contained.
export function linuxClient(
  request: LinuxTransport,
  list: LinuxAPI['list'],
  memory: LinuxAPI['memory'],
  pwd: LinuxAPI['pwd'],
  cd: LinuxAPI['cd'],
): LinuxAPI {
  function failure(
    kind: ExecError['kind'],
    message: string,
    result?: LinuxResult,
    cause?: unknown,
  ): ExecError {
    return Object.assign(new Error(message, { cause }), {
      name: 'ExecError',
      kind,
      stdout: result?.stdout ?? '',
      stderr: result?.stderr ?? '',
      exitCode: result?.exitCode ?? null,
      signal: result?.signal ?? null,
    })
  }

  // Methods live on the prototype so a result can still cross IPC as plain data.
  class Result implements ExecResult {
    stdout: string
    stderr: string
    exitCode: number | null
    signal: number | null
    constructor(raw: LinuxResult) {
      this.stdout = raw.stdout
      this.stderr = raw.stderr
      this.exitCode = raw.exitCode
      this.signal = raw.signal
    }
    get ok() {
      return this.exitCode === 0 && this.signal === null
    }
    async check() {
      if (!this.ok) {
        const reason =
          this.signal === null ? 'Код выхода · ' + this.exitCode : 'Сигнал Linux · ' + this.signal
        throw failure('exit', this.stderr.trim() || reason, this)
      }
      return this
    }
    async text() {
      return (await this.check()).stdout
    }
    async lines() {
      const text = await this.text()
      if (!text) return []
      const lines = text.split(/\r?\n/)
      if (lines.at(-1) === '') lines.pop()
      return lines
    }
    async json<T = unknown>(): Promise<T> {
      const text = await this.text()
      try {
        return JSON.parse(text)
      } catch (cause) {
        throw failure('json', 'Команда вернула некорректный JSON', this, cause)
      }
    }
  }

  const exec: LinuxAPI['exec'] = (file, args = [], options) => {
    // All readers share this one execution, including concurrent reads.
    const result = request({ file, args, options }).then(
      (raw) => new Result(raw),
      (cause) => {
        throw failure(
          'request',
          cause instanceof Error ? cause.message : String(cause),
          undefined,
          cause,
        )
      },
    )
    return Object.assign(result, {
      check: () => result.then((value) => value.check()),
      text: () => result.then((value) => value.text()),
      lines: () => result.then((value) => value.lines()),
      json: <T = unknown>() => result.then((value) => value.json<T>()),
    })
  }
  const cat = (path: string) => exec('cat', ['--', path])
  function output() {
    const listeners = new Set<(chunk: string) => void>()
    const buffer: string[] = []
    const stream: Output = {
      on(_, listener) {
        listeners.add(listener)
        for (const text of buffer.splice(0)) listener(text)
        return this
      },
      off(_, listener) {
        listeners.delete(listener)
        return this
      },
    }
    return {
      stream,
      push(text: string) {
        if (!listeners.size) buffer.push(text)
        else for (const listener of listeners) listener(text)
      },
    }
  }
  const spawn: LinuxAPI['spawn'] = (file, args = [], options) =>
    new Promise<ChildProcess>((resolve, reject) => {
      const { port1: channel, port2: port } = new MessageChannel()
      const stdout = output(),
        stderr = output()
      let closed = false,
        ended = false
      let finish!: (result: ProcessExit) => void
      const exited = new Promise<ProcessExit>((done) => {
        finish = done
      })
      function complete(result: ProcessExit) {
        closed = true
        channel.close()
        finish(result)
      }
      channel.onmessage = ({ data }) => {
        if (data.stream === 'stdout') return stdout.push(data.text)
        if (data.stream === 'stderr') return stderr.push(data.text)
        if (data.exit) return complete(data.exit)
        if (!data.pid) return
        const child: ChildProcess = {
          pid: data.pid,
          stdout: stdout.stream,
          stderr: stderr.stream,
          exited,
          stdin: {
            write(text) {
              if (closed || ended) throw Error('stdin закрыт')
              if (typeof text !== 'string') throw Error('Ожидается строка')
              channel.postMessage({ write: text })
            },
            end(text) {
              if (text !== undefined) this.write(text)
              if (!closed && !ended) channel.postMessage({ end: true })
              ended = true
            },
          },
          on(_, listener) {
            void exited.then(({ exitCode, signal }) => listener(exitCode, signal))
            return this
          },
          kill(kill = 'SIGTERM') {
            if (closed) return false
            channel.postMessage({ kill })
            return true
          },
        }
        resolve(child)
      }
      request({ file, args, options, port }).catch((error) => {
        complete({ exitCode: null, signal: null, error: String(error) })
        reject(error)
      })
    })
  return Object.freeze<LinuxAPI>({
    pwd,
    cd,
    spawn,
    list,
    async which(name) {
      if (typeof name !== 'string' || !name || /[\/\0\n]/.test(name))
        throw Error('Укажите имя программы без пути')
      const result = await exec('sh', [
        '-c',
        'set -f; IFS=:; for dir in $PATH; do file="$dir/$1"; if [ -f "$file" ] && [ -x "$file" ]; then printf "%s" "$file"; exit 0; fi; done; exit 1',
        'which',
        name,
      ])
      if (result.exitCode === 1 && !result.stderr) return null
      return result.text()
    },
    async kill(target, signal = 'SIGTERM') {
      const pid = typeof target === 'number' ? target : target?.pid
      if (!Number.isSafeInteger(pid) || pid <= 1) throw Error('Недопустимый PID')
      if (!['SIGTERM', 'SIGKILL', 'SIGINT', 'SIGSTOP', 'SIGCONT'].includes(signal))
        throw Error('Неизвестный сигнал')
      const row = typeof target === 'number' ? (await list()).find((item) => item.pid === pid) : target
      if (!row) throw Error('Процесс уже завершён или недоступен')
      if (!row.user) throw Error('Системный процесс')
      // Recheck the start time in the guest in case the PID has been reused.
      const result = await exec('sh', [
        '-ec',
        'pid=$1; born=$2; sig=$3; read -r stat < "/proc/$pid/stat"; set -- ${stat##*) }; [ "${20}" = "$born" ]; kill "-$sig" "$pid"',
        'kill',
        String(pid),
        row.start,
        signal.slice(3),
      ])
      if (!result.ok) throw Error('Процесс уже завершён или недоступен')
    },
    execFile: exec,
    memory,
    exec,
    execAsync: exec,
    isExecError: (error: unknown): error is ExecError =>
      error instanceof Error && error.name === 'ExecError' && 'kind' in error,
    text: (file, args, options) => exec(file, args, options).text(),
    json: <T = unknown>(file: string, args?: string[], options?: LinuxOptions) =>
      exec(file, args, options).json<T>(),
    readText: (path) => cat(path).text(),
    readJSON: <T = unknown>(path: string) => cat(path).json<T>(),
    async readDir(path) {
      if (typeof path !== 'string' || !path) throw Error('Укажите путь в Linux')
      const dir = path.startsWith('/') ? path : './' + path
      const names = await exec('find', [
        dir + '/',
        '-mindepth',
        '1',
        '-maxdepth',
        '1',
        '-printf',
        '%f\\0',
      ]).text()
      return names.split('\0').filter(Boolean)
    },
  })
}

// Validate on the host. Frames can submit messages without using the SDK.
export function validateExecution(
  file: unknown,
  args: unknown,
  options: unknown,
  base: string,
  packagePath = base,
) {
  if (!argument(file) || !file || !Array.isArray(args) || ![...args].every(argument))
    throw Error('Проверьте команду и аргументы')
  if (options !== undefined && (!options || typeof options !== 'object' || Array.isArray(options)))
    throw Error('Проверьте параметры команды')
  const { cwd: directory = base, timeoutMs = 30000, detached = false } = (options ?? {}) as LinuxOptions
  if (typeof detached !== 'boolean') throw Error('detached должен быть boolean')
  const cwd = directory === '.' ? packagePath : directory
  if (!argument(cwd) || !cwd.startsWith('/')) throw Error('Укажите абсолютный путь cwd в Linux')
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000)
    throw Error('timeoutMs должен быть от 1 до 30000')
  return { cwd, timeoutMs, detached }
}
