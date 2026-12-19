import type { Terminal } from '@xterm/xterm'
import type { Pty } from 'unkernel/web'
// Single quotes also protect spaces, shell expansions and Bash history characters.
// The editor rejects control characters before a path reaches the PTY.
export function nodeCommand(path: string) {
  if (/[\x00-\x1f\x7f]/.test(path)) throw Error('Недопустимое имя файла')
  return (
    'node ' +
    (/^[a-zA-Z0-9._/-]+$/.test(path) ? './' + path : "'./" + path.replaceAll("'", "'\\''") + "'")
  )
}

// Input can arrive while the PTY is opening.
const initialInput = new WeakMap<Terminal, () => string>()
export function bufferInput(terminal: Terminal) {
  let text = ''
  const listener = terminal.onData((s) => {
    text += s
  })
  initialInput.set(terminal, () => {
    listener.dispose()
    initialInput.delete(terminal)
    return text
  })
}
// One screen and one PTY per window.
export async function acquireScreen(host: HTMLElement) {
  const [{ Terminal }, { FitAddon }] = await Promise.all([
    import('@xterm/xterm'),
    import('@xterm/addon-fit'),
    import('@xterm/xterm/css/xterm.css'),
  ])
  const terminal = new Terminal({
    fontFamily: '"JetBrains Mono", monospace',
    fontSize: 14,
    scrollback: 5000,
    theme: { background: '#000000', foreground: '#e0e1f2', cursor: '#b49aff' },
  })
  const fit = new FitAddon()
  terminal.loadAddon(fit)
  bufferInput(terminal)
  terminal.open(host)
  const resize = () => {
    if (host.clientWidth && host.clientHeight) fit.fit()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  resize()
  return {
    terminal,
    release() {
      observer.disconnect()
      terminal.dispose()
    },
  }
}

export async function attachTerminal(
  terminal: Terminal,
  pty: Pty,
  signal: AbortSignal,
  beforeCommand?: () => Promise<void>,
) {
  const queued = initialInput.get(terminal)?.()
  let writes = Promise.resolve()
  const send = (text: string) => {
    if (!beforeCommand) return pty.write(text).catch(() => {})
    writes = writes
      .then(async () => {
        if (/[\r\n]/.test(text)) await beforeCommand().catch(() => {})
        if (!signal.aborted) await pty.write(text)
      })
      .catch(() => {})
  }
  if (queued && !signal.aborted) send(queued)
  const input = terminal.onData(send)
  const resize = terminal.onResize(({ cols, rows }) => pty.resize(cols, rows))
  const stop = () => pty.kill('KILL')
  signal.addEventListener('abort', stop, { once: true })
  try {
    if (signal.aborted) stop()
    pty.resize(terminal.cols, terminal.rows)
    // Let xterm parse bursts together. Its callbacks run in write order,
    // so the last callback also drains all earlier writes on shell exit.
    let pendingBytes = 0
    let pendingChunks = 0
    let drained: Promise<void> | undefined
    await pty.output.pipeTo(
      new WritableStream({
        write(bytes) {
          const size = bytes.byteLength
          pendingBytes += size
          pendingChunks++
          drained = new Promise<void>((done) =>
            terminal.write(bytes, () => {
              pendingBytes -= size
              pendingChunks--
              done()
            }),
          )
          if (pendingBytes >= 65536 || pendingChunks >= 128) return drained
        },
        close() {
          return drained
        },
      }),
    )
    const end = await pty.ended
    if (end.type === 'exit') return end.code
    if (end.type === 'signal') return 128 + end.signal
    if (!signal.aborted) throw Error('Соединение с Linux прервано')
  } finally {
    signal.removeEventListener('abort', stop)
    input.dispose()
    resize.dispose()
    await pty.close().catch(() => {})
  }
}
