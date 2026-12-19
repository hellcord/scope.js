import type { Listen, WindowContext } from '../desktop/windows.ts'
import type { Program } from './package-runtime.ts'
import fileAPI from '../sdk/fs.ts?sdk'
import { fsClient } from '../sdk/fs-client.ts'
import { runFS, WorkingDirectory } from './fs-api.ts'
import processAPI from '../sdk/process.ts?sdk'
import mainAPI from '../sdk/main.ts?sdk'
import rendererAPI from '../sdk/renderer.ts?sdk'
import mountSource from '../sdk/mount.ts?sdk'
import uiStyles from '../sdk/ui.css?raw'
import { runLinux } from './linux-api.ts'
import { list, memory } from '../linux/system-info.ts'
import { linuxClient, type LinuxMemory, type LinuxProcess, type LinuxResult } from '../sdk/linux.ts'
import { mainSDK } from './package-sdk.ts'
import { appClient, appImports } from './app-api.ts'
import { moduleGraph } from './modules.ts'
import { emit, on } from 'std:events'
import { prefs } from 'app:settings'
import { library } from '../filesystem/storage.ts'

// The same IPC contract runs in a trusted renderer and in an opaque iframe.
export function rendererIPC(
  invoke: (channel: string, args: unknown[], reply: MessagePort) => void,
  signal?: AbortSignal,
) {
  const channels = new Map<string, Set<(event: object, ...args: unknown[]) => void>>()
  return {
    send(channel: string, args: unknown[]) {
      for (const listener of channels.get(channel) || []) listener({}, ...args)
    },
    ipcRenderer: Object.freeze({
      invoke(channel: string, ...args: unknown[]) {
        return new Promise((resolve, reject) => {
          signal?.throwIfAborted()
          const { port1: reply, port2 } = new MessageChannel()
          function abort() {
            reply.close()
            reject(Error('Окно закрыто'))
          }
          signal?.addEventListener('abort', abort, { once: true })
          reply.onmessage = ({ data }) => {
            signal?.removeEventListener('abort', abort)
            reply.close()
            if (data.error) reject(Error(data.error))
            else resolve(data.result)
          }
          try {
            invoke(channel, args, port2)
          } catch (error) {
            signal?.removeEventListener('abort', abort)
            reply.close()
            port2.close()
            reject(error)
          }
        })
      },
      on(channel: string, listener: (event: object, ...args: unknown[]) => void) {
        if (!channels.has(channel)) channels.set(channel, new Set())
        const set = channels.get(channel)!
        set.add(listener)
        return () => set.delete(listener)
      },
    }),
  }
}
// Runs entirely inside the opaque-origin document. Only the private channel
// can save this package's own state. The host chooses the storage key.
function init(
  token: string,
  value: unknown,
  createIPC: typeof rendererIPC,
  params: unknown,
  createLinux: typeof linuxClient,
  createFS: typeof fsClient,
  pwd: string,
) {
  const { port1, port2 } = new MessageChannel()
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>()
  let seq = 0
  const listeners = new Set<(command: string) => void>()
  const { ipcRenderer, send } = createIPC((channel, args, reply) =>
    port1.postMessage({ invoke: true, channel, args }, [reply]),
  )
  port1.onmessage = ({
    data: { seq, ok, command, result, channel, args, theme, accent, error, path },
  }) => {
    if (path !== undefined) {
      pwd = path
      return
    }
    if (theme) {
      document.documentElement.dataset.scopeTheme = theme
      document.documentElement.style.colorScheme = theme
      document.documentElement.style.setProperty('--scope-system-accent', accent)
      return
    }
    if (channel !== undefined) {
      send(channel, args)
      return
    }
    if (command) {
      for (const listener of listeners) listener(command)
      return
    }
    const op = pending.get(seq)
    if (!op) return
    pending.delete(seq)
    if (ok) op.resolve(result)
    else op.reject(Error(error || 'Storage unavailable'))
  }
  function request(message: object, port?: MessagePort) {
    return new Promise((resolve, reject) => {
      const key = ++seq
      port1.postMessage({ seq: key, ...message }, port ? [port] : [])
      pending.set(key, { resolve, reject })
    })
  }
  const invokeApp = (provider: string, method: string, args: unknown[]) =>
    request({ provider, method, args })
  window.scopeApp = Object.freeze({
    invokeApp,
    params,
    fs: createFS((fs) => request({ fs })),
    linux: createLinux(
      (data) => request({ linux: 'exec', ...data }, data.port) as Promise<LinuxResult>,
      () => request({ linux: 'list' }) as Promise<LinuxProcess[]>,
      () => request({ linux: 'memory' }) as Promise<LinuxMemory>,
      () => pwd,
      (file) => request({ linux: 'cd', file }) as Promise<void>,
    ),
    ipcRenderer,
    dialogs: Object.freeze({
      ask: (title: string, value = '') => invokeApp('app:dialogs', 'ask', [title, value]),
      approve: (title: string) => invokeApp('app:dialogs', 'approve', [title]),
      details: (title: string, message = '') => invokeApp('app:dialogs', 'details', [title, message]),
    }),
    onCommand(listener: (name: string) => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    load: () => value,
    save(data: unknown) {
      value = data
      return request({ data })
    },
  })
  window.addEventListener('keydown', (e) => {
    if (
      e.code === 'Escape' &&
      CSS.supports('selector(select:open)') &&
      document.querySelector('select:open')
    )
      return
    if (
      e.code === 'F8' ||
      e.code === 'Escape' ||
      (e.altKey && /^(Digit[1-9]|BracketLeft|BracketRight)$/.test(e.code))
    ) {
      e.preventDefault()
      port1.postMessage({ key: e.code })
    }
  })
  window.addEventListener('pointerdown', () => port1.postMessage({ focus: true }), true)
  addEventListener('error', (event) => {
    const error = event.message || 'Ошибка загрузки скрипта'
    port1.postMessage({ error })
  })
  addEventListener('load', () => port1.postMessage({ ready: true }), { once: true })
  parent.postMessage(token, '*', [port2])
}
const moduleURL = (code: string) => 'data:text/javascript;charset=utf-8,' + encodeURIComponent(code)
const scriptJSON = (value: unknown) => JSON.stringify(value ?? null).replaceAll('<', '\\u003c')
export async function documentFor(
  { source, entry, params = {} }: Pick<Program, 'source' | 'entry'> & { params?: unknown },
  bootstrap: (...args: never[]) => unknown = init,
  invoke = 'if(typeof program.default==="function") await program.default(scopeApp)',
) {
  const base = new URL(entry.split('/').map(encodeURIComponent).join('/'), 'https://package.invalid/')
  function read(url: URL) {
    const path = decodeURIComponent(url.pathname.slice(1))
    if (url.origin !== base.origin || !Object.hasOwn(source, path))
      throw Error('Файл пакета не найден · ' + path)
    return source[path]
  }
  const graph = moduleGraph(base.origin, read, () => import('./package-jsx.ts'))

  // The import map is private to this sandbox. Renderers cannot import the main SDK.
  if (bootstrap === init || bootstrap === mainSDK) {
    Object.assign(graph.imports, appImports)
    graph.imports['std:process'] = moduleURL(processAPI)
    graph.imports['std:fs'] = moduleURL(fileAPI)
  }
  if (bootstrap === init)
    graph.imports['std:renderer'] = graph.imports['@scope/renderer'] = moduleURL(rendererAPI)
  if (bootstrap === mainSDK)
    graph.imports['std:main'] = graph.imports['@scope/main'] = moduleURL(mainAPI)
  const doc = document.implementation.createHTMLDocument('')
  if (!Object.hasOwn(source, entry) || !/\.(?:html|m?js|jsx|tsx?)$/.test(entry))
    throw Error('Не найден файл окна · ' + entry)
  if (entry.endsWith('.html')) doc.documentElement.innerHTML = source[entry]
  else {
    const script = doc.createElement('script')
    script.type = 'module'
    if (bootstrap === init && /\.[jt]sx$/.test(entry)) {
      // A module without a default export may still mount itself (legacy API).
      script.textContent = `import * as view from ${JSON.stringify(base.pathname)}
        ${mountSource}
        if (typeof view.default === 'function') {
          const dispose = mountWindow(view.default, document.body, scopeApp)
          addEventListener('pagehide', dispose, {once:true})
        }`
    } else if (bootstrap === init) script.setAttribute('src', base.href)
    else script.textContent = 'import * as program from ' + JSON.stringify(base.pathname) + '; ' + invoke
    doc.body.append(script)
  }
  const policy = doc.createElement('meta')
  policy.httpEquiv = 'Content-Security-Policy'
  policy.content =
    "default-src 'none'; script-src 'unsafe-inline' data:; style-src 'unsafe-inline' data:; img-src data: blob:; media-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'"
  for (const node of doc.querySelectorAll('script,link[rel=stylesheet][href],img[src]')) {
    const attr = node.matches('link') ? 'href' : 'src'
    const name = node.getAttribute(attr)
    if (name?.startsWith('data:')) continue
    const target = name ? new URL(name, base) : base
    const type = node.matches('script')
      ? 'text/javascript'
      : attr === 'href'
        ? 'text/css'
        : 'image/svg+xml'
    let content = name ? read(target) : node.textContent
    if (node.getAttribute('type') === 'module') content = await graph.compile(content, target)
    else if (!name) continue
    node.textContent = ''
    node.setAttribute(attr, 'data:' + type + ';charset=utf-8,' + encodeURIComponent(content))
  }
  if (graph.imports['std:ui']) {
    const styles = doc.createElement('style')
    styles.textContent = uiStyles
    doc.head.prepend(styles)
  }
  const map = doc.createElement('script')
  map.type = 'importmap'
  map.textContent = scriptJSON({ imports: graph.imports })
  doc.head.prepend(policy, map)
  return (token: string, value?: unknown, pwd?: string) => {
    const theme = prefs.light ? 'light' : 'dark'
    doc.documentElement.dataset.scopeTheme = theme
    doc.documentElement.style.colorScheme = theme
    doc.documentElement.style.setProperty('--scope-system-accent', prefs.accent)
    const sdk = doc.createElement('script')
    sdk.textContent =
      '(' +
      bootstrap.toString() +
      ')(' +
      scriptJSON(token) +
      ',' +
      scriptJSON(value) +
      (bootstrap === init ? ',' + rendererIPC.toString() + ',' + scriptJSON(params) : '') +
      (bootstrap === mainSDK || bootstrap === init
        ? ',' + linuxClient.toString() + ',' + fsClient.toString() + ',' + scriptJSON(pwd)
        : '') +
      ')'
    policy.after(sdk)
    const html = '<!doctype html>' + doc.documentElement.outerHTML
    sdk.remove()
    return html
  }
}
export function packageMenu(pkg: Program, send: (command: string) => void) {
  return Object.fromEntries(
    Object.entries(pkg.menu).map(([name, items]) => [
      name,
      Object.entries(items).map(([label, command]) => [label, () => send(command)]),
    ]),
  )
}
export type RenderDocument = Awaited<ReturnType<typeof documentFor>>
interface FrameBridge {
  directory: WorkingDirectory
  ready(): void
  fail(error: Error): void
  invoke(msg: { channel: string; args: unknown[] }, reply: MessagePort): void
}
export function packageFrame(pkg: Program, prepared?: RenderDocument, bridge?: FrameBridge) {
  return (el: HTMLElement, _bar: HTMLElement, _listen: Listen, { pwd, isCurrent }: WindowContext) => {
    const directory = bridge?.directory ?? new WorkingDirectory(pwd)
    const token = crypto.randomUUID()
    const frame = document.createElement('iframe')
    frame.title = pkg.title
    frame.className = 'app-frame'
    frame.sandbox = 'allow-scripts'
    frame.style.colorScheme = prefs.light ? 'light' : 'dark'
    const lifetime = new AbortController()
    on(
      'settings',
      () => {
        const theme = prefs.light ? 'light' : 'dark'
        frame.style.colorScheme = theme
        port?.postMessage({ theme, accent: prefs.accent })
      },
      lifetime.signal,
    )
    const key = 'state/' + pkg.id
    let closed = false,
      port: MessagePort | undefined
    const invokeApp = appClient(pkg.title, lifetime.signal, isCurrent)
    function connect(e: MessageEvent) {
      if (e.source !== frame.contentWindow || e.data !== token || !e.ports[0]) return
      window.removeEventListener('message', connect)
      const endpoint = (port = e.ports[0])
      directory.subscribe((path) => endpoint.postMessage({ path }), lifetime.signal)
      endpoint.postMessage({ path: directory.path })
      port.postMessage({ theme: frame.style.colorScheme, accent: prefs.accent })
      endpoint.onmessage = async ({ data: msg, ports }) => {
        if (!msg || closed || !el.isConnected) return
        if (msg.ready) return bridge?.ready()
        if (msg.error && bridge) return bridge.fail(Error(msg.error))
        if (msg.invoke && ports[0]) {
          if (bridge) bridge.invoke(msg, ports[0])
          else ports[0].postMessage({ error: 'У приложения нет главного модуля' })
          return
        }
        if (msg.focus) return el.closest('.window')?.dispatchEvent(new Event('focusin'))
        if (msg.key && /^(F8|Escape|Digit[1-9]|BracketLeft|BracketRight)$/.test(msg.key))
          return emit('video-key', msg.key)
        if (!Number.isInteger(msg.seq)) return
        if (msg.provider !== undefined || msg.linux !== undefined || msg.fs !== undefined) {
          const seq = msg.seq
          try {
            const { signal } = lifetime
            let result: unknown
            if (msg.provider !== undefined) result = await invokeApp(msg.provider, msg.method, msg.args)
            else if (msg.fs !== undefined) result = await runFS(directory.path, signal, msg.fs)
            else if (msg.linux === 'cd') await directory.change(msg.file, signal)
            else if (msg.linux === 'list') result = await list(signal)
            else if (msg.linux === 'memory') result = await memory(signal)
            else result = await runLinux(pkg, directory.path, signal, msg)
            if (!closed) endpoint.postMessage({ seq, ok: true, result })
          } catch (error) {
            if (!closed)
              endpoint.postMessage({
                seq,
                ok: false,
                error: String(error instanceof Error ? error.message : error),
              })
          }
          return
        }
        let ok = false
        try {
          const json = JSON.stringify(msg.data)
          if (json !== undefined) {
            await library.set(key, JSON.parse(json))
            ok = true
          }
        } catch {}
        endpoint.postMessage({ seq: msg.seq, ok })
      }
    }
    window.addEventListener('message', connect)
    Promise.all([library.get(key), prepared ?? documentFor(pkg)])
      .then(([value, render]) => {
        if (closed || !el.isConnected) return
        frame.srcdoc = render(token, value, directory.path)
        el.append(frame)
      })
      .catch((err) => {
        if (!closed) {
          el.textContent = String(err)
          bridge?.fail(err)
        }
      })
    return {
      menu: packageMenu(pkg, (command) => port?.postMessage({ command })),
      command(command: string) {
        port?.postMessage({ command })
      },
      send(channel: string, args: unknown[]) {
        if (!port) throw Error('Дождитесь загрузки окна')
        port.postMessage({ channel, args })
      },
      close() {
        closed = true
        lifetime.abort()
        frame.remove()
        window.removeEventListener('message', connect)
        port?.close()
      },
    }
  }
}
