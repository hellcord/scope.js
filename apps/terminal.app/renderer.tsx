import type { SystemWindow } from 'std:windows'
import './terminal.css'
import { boot, runtime, runShell } from 'std:linux'
import { acquireScreen, nodeCommand, attachTerminal } from './pty.ts'
import { $, action } from 'std:dom'
import { notify } from 'app:panel'

import { useLayoutEffect } from 'preact/hooks'
import { Button } from 'std:ui'
import { RefreshCw } from 'lucide'

export type Controller = ReturnType<typeof connect>
export default function Terminal(props: SystemWindow) {
  useLayoutEffect(() => {
    const controller = connect(props)
    Object.defineProperties(props.controls, Object.getOwnPropertyDescriptors(controller))
  }, [])
  return (
    <div class="terminal-body">
      <div class="connecting">
        <span role="status"></span>
        <Button action="retry" label="Повторить запуск" icon={RefreshCw}>
          Повторить запуск
        </Button>
      </div>
      <div class="tty bash"></div>
    </div>
  )
}

function connect({ root: el, listen, signal, ctx }: SystemWindow) {
  const info = $('.connecting', el)
  const message = $('span', info)
  const retry = action(info, 'retry')
  const host = $('.tty', el)
  let cwd = ctx.pwd,
    shell: import('@xterm/xterm').Terminal | null = null,
    pending: { path: string; command: string } | null = null,
    running: { path: string; command: string } | null = null,
    manual = false,
    ready = false
  function focus() {
    shell?.focus()
  }

  // Only submit editor runs to an untouched prompt in a window created for F5.
  // Never send a command into a user's partial line, REPL or foreground job.
  let submitting = false
  function submit() {
    if (!shell || !pending || !ready || signal.aborted) return
    running = pending
    pending = null
    ready = false
    submitting = true
    try {
      shell.input(running.command + '\r', false)
    } finally {
      submitting = false
    }
  }
  function progress({ state, message: stage }: { state: string; message: string }) {
    if (!signal.aborted && state === 'loading' && retry.hidden) message.textContent = stage
  }
  listen('linux', progress)
  retry.addEventListener('click', start, { signal })
  async function start() {
    retry.hidden = true
    info.hidden = false
    message.textContent = 'Запуск терминала…'
    progress(runtime)
    let screen
    try {
      await boot()
      if (signal.aborted) return
      screen = await acquireScreen(host)
      if (signal.aborted) return
      const terminal = screen.terminal
      shell = terminal
      $<HTMLTextAreaElement>('textarea', host).setAttribute('aria-label', 'Ввод Bash')
      shell.onData((data) => {
        if (submitting || (running && data === '\x03')) return
        manual = true
        if (pending) {
          pending = null
          notify('Запуск отменён из-за ввода в терминале')
        }
      })
      // Readline can omit or repeat parts of PS1 on redraw. Only the first
      // launch needs to wait for readline, to avoid echoing the command twice.
      let firstPrompt = true
      shell.parser.registerOscHandler(133, (data) => {
        if (data === 'B') {
          if (!firstPrompt) return true
          firstPrompt = false
        } else if (/^D;\d+$/.test(data)) {
          if (firstPrompt) return true
        } else return false
        running = null
        ready = true
        submit()
        return true
      })
      info.hidden = true
      shell.write(
        '\x1b[36mScope.js\x1b[0m  ·  Bash  ·  ' + cwd.replace(/^\/home\/user(?=\/|$)/, '~') + '\r\n',
      )
      if (ctx.isCurrent()) focus()
      while (!signal.aborted) {
        await runShell(shell, signal, (pty, sync) => attachTerminal(terminal, pty, signal, sync), cwd)
        if (!signal.aborted) shell.write('\r\nНовая сессия Bash\r\n')
      }
    } catch (error) {
      if (signal.aborted) return
      info.hidden = false
      message.textContent = (error instanceof Error ? error.message : String(error)) || String(error)
      retry.hidden = false
    } finally {
      ready = false
      running = null
      shell = null
      screen?.release()
    }
  }
  start()
  return {
    key: ctx.key,
    commands: {
      clear: () => {
        shell?.clear()
        focus()
      },
    },
    get reusable() {
      return !manual && !signal.aborted
    },
    startAt(dir: string) {
      cwd = dir
    },
    run(path: string) {
      if (signal.aborted) return
      // An unsuccessful boot retains the last request for Retry. F5 can replace it.
      if ((pending && retry.hidden) || running)
        return notify('Команда уже выполняется. Для остановки нажмите Ctrl+C.')
      try {
        pending = { path, command: nodeCommand(path) }
      } catch (error) {
        return notify(error instanceof Error ? error.message : String(error))
      }
      if (!retry.hidden) start()
      else submit()
    },
    description: () => running?.path || pending?.path || cwd.replace(/^\/home\/user(?=\/|$)/, '~'),
    focus,
  }
}
