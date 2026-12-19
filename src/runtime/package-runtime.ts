import { appClient } from './app-api.ts'
import type { Listen, RendererContext, WindowContext } from '../desktop/windows.ts'
import type { Bindings } from '../sdk/main.ts'
import type { AppSpec } from './catalog.ts'
import type { RenderDocument } from './package-frame.ts'
import type { ComponentType } from 'preact'
import { mountWindow } from '../sdk/mount.ts'
import '../sdk/ui.css'
import { fsClient, type FileAPI } from '../sdk/fs-client.ts'
import { runFS, WorkingDirectory } from './fs-api.ts'
import { runLinux } from './linux-api.ts'
import { list, memory } from '../linux/system-info.ts'
import { emit, on } from 'std:events'
import { notify } from 'app:panel'
import { openApp, manage } from '../desktop/windows.ts'
import { documentFor, packageFrame, packageMenu, rendererIPC } from './package-frame.ts'
import { packageSource } from './package-volume.ts'
import { linuxClient, type LinuxAPI } from '../sdk/linux.ts'
import { mainSDK, type MainRequest } from './package-sdk.ts'

export interface Program extends AppSpec {
  source: Record<string, string>
  entry: string
  menu: Record<string, Record<string, string>>
  commands: Record<string, string>
  version?: string
  dir?: string
}
type MountArgs = [el: HTMLElement, bar: HTMLElement, listen: Listen, ctx: WindowContext]
type Controller = {
  close?: () => void
  command?: (name: string) => void
  send?: (channel: string, args: unknown[]) => void
}
export type ProgramFactory = (...args: MountArgs) => Controller
type ShellServices = { emit: typeof emit; notify: typeof notify; on: typeof on }
type Main = (sdk: Bindings) => Promise<void>
type ViewServices = Pick<ShellServices, 'emit' | 'notify'> & {
  fs: FileAPI
  linux: LinuxAPI
  ipcRenderer: ReturnType<typeof rendererIPC>['ipcRenderer']
}
export type SystemWindow = ViewServices & {
  ctx: RendererContext
  params: unknown
  listen: Listen
  controls: Controller
  root: HTMLElement
  bar: HTMLElement
  signal: AbortSignal
}
type Renderer = ComponentType<SystemWindow>
type BuiltIn = { pkg: Program; main?: Main; renderer: Renderer | null }
type HostPort = Pick<MessagePort, 'postMessage'> & Partial<Pick<MessagePort, 'close'>>
// A byte-identical copy can reuse the compiled controller. Neither the id nor
// a manifest flag grants privileges. Never evaluate copied JS in the shell.
const controllers = new Map<string, BuiltIn>()
const viewFile = ({ source }: Program) =>
  ['renderer.tsx', 'renderer.jsx', 'renderer.ts', 'renderer.js'].find((file) =>
    Object.hasOwn(source, file),
  ) ?? 'renderer.js'
export async function prepareProgram(pkg: Program): Promise<ProgramFactory> {
  if (!pkg.main) return packageFrame(pkg, await documentFor(pkg), undefined)
  const builtIn = controllers.get(pkg.source[viewFile(pkg)])
  const sameView =
    builtIn &&
    Object.entries(builtIn.pkg.source).every(
      ([file, code]) =>
        file === 'manifest.json' || file === builtIn.pkg.main || pkg.source[file] === code,
    )
  if (
    sameView &&
    pkg.main === builtIn.pkg.main &&
    pkg.source[pkg.main] === builtIn.pkg.source[pkg.main]
  ) {
    return (...args: MountArgs) => start(pkg, null, args, builtIn)
  }
  // An edited main always runs in the sandbox. Its renderer may still be a
  // reference to a shipped view. Never pass local source to that view.
  const view = sameView ? { renderer: builtIn.renderer, pkg: builtIn.pkg } : null
  const render = await documentFor(pkg, mainSDK)
  return (...args: MountArgs) => start(pkg, render, args, view)
}

// Shell commands (openFile, focus, restore) need the first controller synchronously.
// Built-in mains use the same SDK with local dispatch instead of a sandbox round trip.
export function systemProgram(spec: AppSpec, main: Main, renderer: Renderer | null): ProgramFactory {
  if (!spec.main) throw Error('Не указан главный модуль · ' + spec.id)
  const pkg: Program = {
    commands: spec.commands ?? {},
    ...spec,
    entry: spec.main,
    menu: {},
    source: packageSource(spec.id),
  }
  const builtIn = { main, renderer, pkg }
  controllers.set(pkg.source[viewFile(pkg)], builtIn)
  return (...args: MountArgs) => start(pkg, null, args, builtIn)
}

// The desktop reserves one window when launching an app. The first
// Window claims it. The isolated main outlives any individual view.
function start(pkg: Program, render: RenderDocument | null, first: MountArgs, system: BuiltIn | null) {
  const directory = new WorkingDirectory(first[3].pwd)
  const lifetime = new AbortController()
  const { signal } = lifetime
  const windows = new Map<number, ReturnType<typeof mount>>()
  let main: HTMLIFrameElement | undefined
  let host: HostPort,
    claimed = false
  directory.subscribe((path) => host?.postMessage({ event: 'pwd', path }), signal)
  function mount(...[el, bar, listen, ctx]: MountArgs) {
    let view: Controller | undefined,
      rejectLoad: ((reason: Error) => void) | undefined,
      revision = 0,
      title = pkg.title
    el.textContent = 'Запуск…'
    const queued = new Set<string>()
    let ready = false
    function command(name: string) {
      if (!ready) queued.add(name)
      else view?.command?.(name)
    }
    const slot = {
      key: ctx.key,
      isCurrent: ctx.isCurrent,
      quit,
      resizeWindow: ctx.resizeWindow,
      setTitle(value: unknown) {
        title = String(value || pkg.title).slice(0, 120)
        bar.querySelector('strong')!.textContent = title
        el.closest('.window')!.setAttribute('aria-label', title)
      },
      menu: packageMenu(pkg, command),
      command,
      description: () => (title === pkg.title ? '' : title),
      send(channel: string, args: unknown[]) {
        if (!view) throw Error('Сначала вызовите loadFile')
        view.send?.(channel, args)
      },
      async load(file: unknown, id: number, params: unknown) {
        if (typeof file === 'string') file = file.replace(/^\.\//, '')
        if (typeof file !== 'string' || file === pkg.entry)
          throw Error('Укажите HTML, JS, TS, JSX или TSX окна')
        if (system?.main && !system.renderer) el.closest('.window')!.classList.add(system.pkg.id)
        if (system?.renderer && file === viewFile(system.pkg)) {
          revision++
          if (view) throw Error('Системное окно уже загружено')
          el.closest('.window')!.classList.add(system.pkg.id)
          el.replaceChildren()
          const { ipcRenderer, send } = rendererIPC(
            (channel, args, reply) => host.postMessage({ event: 'invoke', id, channel, args }, [reply]),
            ctx.signal,
          )
          const fs = fsClient((data) => runFS(directory.path, ctx.signal, data))
          const linux = linuxClient(
            (data) => runLinux(pkg, directory.path, ctx.signal, data),
            () => list(ctx.signal),
            () => memory(ctx.signal),
            () => directory.path,
            (path) => directory.change(path, ctx.signal),
          )
          view = {}
          view.close = mountWindow(system.renderer, el, {
            params,
            ipcRenderer,
            fs,
            linux,
            listen,
            emit,
            notify,
            ctx: { ...ctx, fs, linux },
            controls: view,
            root: el,
            bar,
          })
          ready = true
          const controls = Object.getOwnPropertyDescriptors(view)
          delete controls.close
          Object.defineProperties(slot, controls)
          slot.send = send
          return
        }
        if (system?.renderer && view) throw Error('Откройте другое окно')
        // Keep the current view interactive if the replacement cannot be compiled.
        const current = ++revision
        const doc = await documentFor({ ...pkg, entry: file, params })
        if (current !== revision) throw Error('Загрузка прервана')
        if (ctx.signal.aborted) throw Error('Окно закрыто')
        ready = false
        rejectLoad?.(Error('Загрузка прервана'))
        view?.close?.()
        el.replaceChildren()
        return new Promise((resolve, reject) => {
          rejectLoad = reject
          view = packageFrame(pkg, doc, {
            directory,
            ready() {
              if (rejectLoad !== reject) return
              rejectLoad = undefined
              ready = true
              for (const name of queued) command(name)
              queued.clear()
              resolve(undefined)
            },
            fail(error) {
              if (rejectLoad !== reject) return
              rejectLoad = undefined
              reject(error)
            },
            invoke({ channel, args }, reply) {
              host.postMessage({ event: 'invoke', id, channel, args }, [reply])
            },
          })(el, bar, listen, ctx)
        })
      },
      close() {
        revision++
        rejectLoad?.(Error('Окно закрыто'))
        rejectLoad = undefined
        queued.clear()
        try {
          view?.close?.()
        } finally {
          for (const [id, win] of windows)
            if (win === slot) {
              windows.delete(id)
              host?.postMessage({ event: 'closed', id })
            }
          if (!windows.size) {
            lifetime.abort()
            host?.close?.()
            main?.remove()
          }
        }
      },
    }
    return slot
  }
  const initial = mount(first[0], first[1], first[2], first[3])
  function quit() {
    if (!claimed) manage('close', initial.key)
    for (const win of [...windows.values()]) manage('close', win.key)
  }
  const invokeApp = appClient(pkg.title, signal, () =>
    claimed ? [...windows.values()].some((win) => win.isCurrent()) : initial.isCurrent(),
  )
  async function handle({
    provider,
    method,
    action,
    fs,
    port,
    id,
    options,
    file,
    args,
    title,
    channel,
    message,
    params,
  }: MainRequest) {
    if (action === 'error') {
      if (signal.aborted) return
      const error = String(message).slice(0, 300)
      if (!claimed || !first[0].childElementCount) first[0].textContent = error
      notify(pkg.title + ' · ' + error)
      return
    }
    if (action === 'api') return invokeApp(provider, method, args)
    if (action === 'quit') return quit()
    if (action === 'cd') return directory.change(file ?? '', signal)
    if (action === 'fs' && fs) return runFS(directory.path, signal, fs)
    if (action === 'list') return list(signal)
    if (action === 'memory') return memory(signal)
    if (action === 'exec') return runLinux(pkg, directory.path, signal, { file, args, options, port })
    if (typeof id !== 'number' || !Number.isSafeInteger(id)) throw Error('Неверный номер окна')
    if (action === 'create') {
      if (windows.size >= 12 || windows.has(id)) throw Error('Нельзя создать окно')
      const child = claimed ? openApp(pkg.id, false, { child: mount, pwd: directory.path }) : initial
      if (!child || !('setTitle' in child)) throw Error('Окно не создано')
      const slot = child as ReturnType<typeof mount>
      claimed = true
      windows.set(id, slot)
      slot.setTitle(options?.title)
      if (!system || options?.width || options?.height)
        slot.resizeWindow(options?.width, options?.height)
      return
    }
    const win = windows.get(id)
    if (!win) throw Error('Окно закрыто')
    if (action === 'load') return win.load(file, id, params)
    if (action === 'title') return win.setTitle(title)
    if (action === 'send') {
      if (typeof channel !== 'string' || !Array.isArray(args)) throw Error('Неверное сообщение')
      return win.send(channel, args)
    }
    if (['focus', 'close', 'min'].includes(action)) manage(action, win.key)
  }
  if (system?.main) {
    const sdk = mainSDK(
      null,
      {
        handle,
        signal,
        connect(port) {
          host = port as HostPort
        },
      },
      linuxClient,
      fsClient,
      directory.path,
    )
    const desktop = pkg.id === system.pkg.id ? { emit, notify, on } : undefined
    system.main({ ...sdk!, desktop }).catch((error) => handle({ action: 'error', message: error }))
    return initial
  }
  const token = crypto.randomUUID()
  main = document.createElement('iframe')
  main.hidden = true
  main.sandbox = 'allow-scripts'
  main.title = pkg.title + ' · main'
  function connect(event: MessageEvent) {
    if (event.source !== main?.contentWindow || event.data !== token || !event.ports[0]) return
    window.removeEventListener('message', connect)
    const endpoint = (host = event.ports[0])
    endpoint.onmessage = async ({ data }) => {
      if (signal.aborted) return
      try {
        const result = await handle(data)
        host.postMessage({ seq: data.seq, result })
      } catch (error) {
        host.postMessage({
          seq: data.seq,
          error: error instanceof Error ? error.message : String(error),
        })
      }
    }
  }
  window.addEventListener('message', connect, { signal })
  if (!render) throw Error('Нет главного модуля')
  main.srcdoc = render(token, undefined, directory.path)
  document.body.append(main)
  return initial
}
