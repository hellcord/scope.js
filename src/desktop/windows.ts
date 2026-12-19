import type { AppController } from './controllers.ts'
import type { ProgramFactory } from '../runtime/package-runtime.ts'
export type { AppController } from './controllers.ts'
import { names, catalog, factories } from '../runtime/catalog.ts'
import { root } from '../linux/linux-files.ts'
import { $ } from 'std:dom'
import { on, emit } from 'std:events'
import { read, save } from 'std:storage'
import { prefs } from 'app:settings'
import { notify } from 'app:panel'

export type Listen = typeof on
export interface RendererContext extends WindowContext {
  readonly fs: import('../sdk/fs-client.ts').FileAPI
  readonly linux: import('../sdk/linux.ts').LinuxAPI
}
export interface WindowContext {
  readonly pwd: string
  key: string
  ordinal: number
  restored: boolean
  signal: AbortSignal
  isCurrent(): boolean
  resizeWindow(width?: number, height?: number): void
  detachTab(data: unknown, point?: { x: number; y: number }): void
  read<T>(name: string, fallback: T): T
  save(name: string, value: unknown): void
}
const stage = $('#stage')
export type ShellWindow = ReturnType<typeof make>
export type SavedWindow = ReturnType<typeof capture>[number]
const windows = new Map<string, ShellWindow>()
let ui: typeof import('app:desktop').windowUI
let background = false
export const getWindow = (key: string) => windows.get(key)
export const recent = (id: string) =>
  [...windows.values()].filter((w) => w.id === id && w.running).sort((a, b) => b.z - a.z)[0]
function nextKey(id: string) {
  if (!windows.has(id)) return id
  let i = 2
  while (windows.has(id + ':' + i)) i++
  return id + ':' + i
}
export function runningCounts() {
  const counts = new Map<string, number>()
  for (const w of windows.values()) if (w.running) counts.set(w.id, (counts.get(w.id) || 0) + 1)
  return counts
}
function announce() {
  const w = current()
  for (const entry of windows.values()) entry.el.classList.toggle('focused', entry === w)
  emit('focus-window', w)
}
let z = 10
let layout = read<
  Record<string, { x: number; y: number; w: number; h: number; max: boolean; tile: string | null }>
>('layout', {})
const mobile = () => stage.clientWidth < 850
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
export const current = (): ShellWindow | undefined =>
  background
    ? undefined
    : [...windows.values()]
        .filter((w) => w.running && !w.el.hidden && !w.minimized)
        .sort((a, b) => b.z - a.z)[0]
function usable() {
  const top = $('#bar').offsetHeight,
    bottom = $('#dock').offsetHeight
  return { x: 0, y: top, w: stage.clientWidth, h: stage.clientHeight - top - (bottom ? bottom + 14 : 0) }
}
function initial(id: string) {
  const { w, h, y: top } = usable()
  const side = Math.round(w * 0.024),
    gap = Math.min(20, Math.round(w * 0.014))
  const width = w - 2 * side - gap,
    left = Math.round(width * 0.546)
  const margin = Math.max(9, Math.round(h * 0.033))
  const pair = { x: side, y: top + margin, w: left, h: h - margin * 2 }
  const spec = catalog[id]
  if (spec.slot === 'left') return pair
  if (spec.slot === 'right') return { ...pair, x: side + left + gap, w: width - left }
  const [a, b] = spec.size ?? [540, 380]
  return { x: (w - a) / 2, y: top + (spec.bottom ? h - b - 10 : (h - b) / 2), w: a, h: b }
}
export function tileVisible() {
  if (mobile()) return
  const visible = capture()
    .filter((item) => !item.minimized)
    .reverse()
  ui.layoutFor(visible.length, usable().h)
    .slice(0, visible.length)
    .forEach((zone, i) => windows.get(visible[i].key)?.snap(zone))
}
export function arrange() {
  layout = {}
  save('layout', layout)
  for (const w of windows.values()) {
    w.rect = initial(w.id)
    w.max = false
    w.tile = null
    w.place()
  }
}
export function capture(scene = false) {
  return [...windows.values()]
    .filter((w) => w.running)
    .sort((a, b) => a.z - b.z)
    .map((w) => ({
      id: w.id,
      key: w.key,
      ...(scene === true ? { state: w.app.snapshot?.() } : {}),
      minimized: !!w.minimized,
      rect: { ...w.rect },
      max: w.max,
      tile: w.tile,
    }))
}
function persist() {
  save('session', capture())
}
export function restore(entries: SavedWindow[], scene = false) {
  if (scene)
    for (const w of windows.values())
      if (w.running && !entries.some((e) => (e.key || e.id) === w.key) && !w.minimized) w.hide(false)
  const launched = new Set<string>()
  for (const entry of entries) {
    if (!Object.hasOwn(factories, entry.id)) continue
    // Reuse live views in scenes. On cold start only main.js can recreate them.
    const packaged = catalog[entry.id].packaged
    let key = entry.key || entry.id
    if (packaged) {
      if (windows.get(key)?.id !== entry.id) {
        if (launched.has(entry.id) || recent(entry.id)) continue
        key = entry.id
      }
      launched.add(entry.id)
    } else if (
      key !== entry.id &&
      (!catalog[entry.id].multiple ||
        !key.startsWith(entry.id + ':') ||
        !/^\d+$/.test(key.split(':')[1]) ||
        key.split(':').length !== 2)
    )
      continue
    openApp(entry.id, false, { key, restored: true })
    const w = windows.get(key)
    if (!w) continue
    if (scene) {
      if (entry.state) w.app.restore?.(entry.state)

      w.rect = { ...entry.rect }
      w.max = entry.max
      w.tile = ui.zones.includes(entry.tile ?? '') ? entry.tile : null
      remember(w)
      w.place()
    }
    if (entry.minimized) w.hide(false)
  }
  persist()
}
export function focusWindow(key: string) {
  const w = windows.get(key)
  if (w) return openApp(w.id, false, { key })
}
export function manage(cmd: string, key: string = current()?.key ?? '') {
  const w = windows.get(key) || recent(key)
  if (!w?.running) return
  if (cmd === 'close') return w.hide(true)
  if (cmd === 'min' && !w.minimized) w.hide(false)
  if (cmd === 'focus') return focusWindow(w.key)
  if (ui.zones.includes(cmd) || cmd === 'restore') {
    focusWindow(w.key)
    w.snap(cmd === 'restore' ? null : cmd)
  }
  if (cmd === 'max') {
    focusWindow(w.key)
    w.maximize()
  }
}
export const instance = (id: string) => recent(id)?.app
function remember(w: ShellWindow) {
  layout[w.key] = { ...w.rect, max: w.max, tile: w.tile }
  save('layout', layout)
  persist()
}
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
function motion(w: ShellWindow, frames: Keyframe[], complete?: () => void) {
  w.animation?.cancel()
  if (reduced.matches || prefs.reduceMotion) {
    complete?.()
    return
  }
  const a = w.el.animate(frames, { duration: 205, easing: 'cubic-bezier(.22,.75,.22,1)' })
  w.animation = a
  a.onfinish = () => {
    if (w.animation === a) {
      w.animation = null
      complete?.()
    }
  }
}
function folded(w: ShellWindow) {
  const b = w.el.getBoundingClientRect()
  const icon = $('#dock [data-id="' + w.id + '"]')?.getBoundingClientRect()
  const x = icon?.width ? icon.left + icon.width / 2 : innerWidth / 2
  const y = icon?.height ? icon.top + icon.height / 2 : innerHeight
  return {
    opacity: 0.05,
    transform:
      'translate(' + (x - b.left - b.width / 2) + 'px,' + (y - b.top - b.height / 2) + 'px) scale(.09)',
  }
}
const still = { opacity: 1, transform: 'none' }
function drag(w: ShellWindow, e: PointerEvent, direction: string) {
  if (
    e.button !== 0 ||
    mobile() ||
    (direction && w.max) ||
    (e.target as Element).closest('button,input,select,a')
  )
    return
  e.preventDefault()
  w.animation?.cancel()
  w.focus()
  const handle = e.currentTarget as HTMLElement
  handle.setPointerCapture(e.pointerId)
  document.body.classList.add('dragging')
  let view = w.el.getBoundingClientRect()
  const start = { x: view.x, y: view.y, w: view.width, h: view.height },
    x = e.clientX,
    y = e.clientY
  const previous = { rect: { ...w.rect }, max: w.max, tile: w.tile }
  let zone: string | null = null,
    cancelled = false
  const preview = document.createElement('div')
  preview.className = 'snap-preview'
  handle.onpointercancel = () => {
    cancelled = true
  }
  handle.onpointermove = (ev) => {
    const dx = ev.clientX - x,
      dy = ev.clientY - y
    if (!direction) {
      const area = usable()
      const next = ui.edge(ev.clientX, ev.clientY, area)
      if (next !== zone) {
        zone = next
        if (zone) {
          const box = ui.tileBox(area, zone)
          Object.assign(preview.style, {
            left: box.x + 'px',
            top: box.y + 'px',
            width: box.w + 'px',
            height: box.h + 'px',
          })
          stage.append(preview)
        } else preview.remove()
      }
    }
    if (!direction && (w.max || w.tile)) {
      if (Math.hypot(dx, dy) < 5) return
      w.max = false
      w.tile = null
      Object.assign(start, { ...w.rect, x: x - w.rect.w * ((x - view.x) / view.width), y: y - 16 })
    }
    const r = { ...start }
    if (!direction) {
      r.x = clamp(r.x + dx, 75 - r.w, innerWidth - 75)
      r.y = clamp(r.y + dy, -10, innerHeight - 24)
      w.rect = r
      if (w.el.matches('.full,.tiled')) {
        w.place()
        view = w.el.getBoundingClientRect()
      } else w.el.style.transform = 'translate(' + (r.x - view.x) + 'px,' + (r.y - view.y) + 'px)'
      return
    }
    if (direction.includes('e')) r.w += dx
    if (direction.includes('s')) r.h += dy
    if (direction.includes('w')) {
      r.x += dx
      r.w -= dx
    }
    if (direction.includes('n')) {
      r.y += dy
      r.h -= dy
    }
    if (r.w < 335 || r.h < 230) return
    w.tile = null
    w.rect = r
    w.place()
  }
  handle.onlostpointercapture = () => {
    document.body.classList.remove('dragging')
    handle.onpointermove = null
    preview.remove()
    handle.onlostpointercapture = null
    handle.onpointercancel = null
    w.el.style.transform = ''
    if (cancelled) Object.assign(w, previous)
    else if (zone) {
      w.rect = previous.rect
      w.snap(zone)
      return
    }
    remember(w)
    w.place()
  }
}
function make(id: string, key: string, restored: boolean, pwd: string, child?: ProgramFactory) {
  const lifetime = new AbortController()
  const listen: Listen = (key, fn) => on(key, fn, lifetime.signal)
  const el = document.createElement('section')
  el.className = 'window ' + (catalog[id].packaged ? 'packaged' : id)
  el.dataset.app = id
  el.dataset.window = key
  el.setAttribute('aria-label', names[id])
  stage.append(el)
  const ordinal = Number(key.split(':')[1] || 1)
  const offset = ((ordinal - 1) % 7) * 24
  const controller: AppController = {}
  const w = {
    animation: null as Animation | null,
    running: false,
    minimized: false,
    packageBounds: false,
    closing: null as Promise<void> | null,
    lastFocus: null as HTMLElement | null,
    app: controller,
    key,
    id,
    ordinal,
    pwd,
    el,
    z: 0,
    rect: layout[key]
      ? { x: layout[key].x, y: layout[key].y, w: layout[key].w, h: layout[key].h }
      : initial(id),
    tile: ui.zones.includes(layout[key]?.tile ?? '') ? layout[key].tile : null,
    max: !!layout[key]?.max,
    place() {
      if (!layout[key] && !w.packageBounds) {
        w.rect = initial(id)
        if (offset) {
          w.rect.x = Math.max(
            0,
            Math.min(
              innerWidth - w.rect.w,
              w.rect.x + (catalog[id].slot === 'right' ? -offset : offset),
            ),
          )
          w.rect.y = Math.min(innerHeight - w.rect.h, w.rect.y + offset)
        }
      }
      const W = stage.clientWidth,
        H = stage.clientHeight
      const r = { ...w.rect }
      r.w = clamp(r.w, 335, W)
      r.h = clamp(r.h, 230, H)
      r.x = clamp(r.x, 75 - r.w, W - 75)
      r.y = clamp(r.y, -10, H - 24)
      const full = w.max || mobile()
      const box = full ? usable() : w.tile ? ui.tileBox(usable(), w.tile) : r
      updateFrame()
      el.classList.toggle('tiled', !!w.tile && !full)
      Object.assign(el.style, {
        left: box.x + 'px',
        top: box.y + 'px',
        width: box.w + 'px',
        height: box.h + 'px',
      })
      el.classList.toggle('full', full)
      w.app?.resize?.()
    },
    focus() {
      if (el.hidden || w.minimized || !w.running) return
      if (current() === w && w.z > 0 && el.classList.contains('focused')) return
      if (document.activeElement?.closest?.('.window') && !el.contains(document.activeElement))
        (document.activeElement as HTMLElement).blur?.()
      background = false
      w.z = ++z
      el.style.zIndex = String(w.z)
      announce()
      w.app?.activated?.()
      persist()
    },
    hide(close: boolean, confirmed = false): void | Promise<void> {
      if (!w.running || (!close && w.minimized)) return
      if (close && !confirmed && w.app.beforeClose) {
        if (w.closing) return w.closing
        const allowed = w.app.beforeClose()
        if (typeof allowed !== 'boolean') {
          w.closing = allowed
            .then((ok: boolean) => {
              if (ok) w.hide(true, true)
            })
            .finally(() => {
              w.closing = null
            })
          return w.closing
        }
        if (!allowed) return
      }
      if (!el.hidden && !close) {
        w.minimized = true
        el.inert = true
        motion(w, [still, folded(w)], () => {
          el.hidden = true
        })
      } else {
        w.animation?.cancel()
        el.hidden = true
      }
      if (close) {
        w.running = false
        emit('stopped', key)

        w.minimized = false
        try {
          w.app.close?.()
        } catch (error) {
          notify(error instanceof Error ? error.message : String(error))
        } finally {
          dispose()
        }
      }
      announce()
      current()?.app.activated?.()
      persist()
    },
    maximize() {
      w.snap(w.max ? w.tile : 'max')
    },
    snap(zone: string | null) {
      if (mobile()) return
      const before = el.getBoundingClientRect()
      w.max = zone === 'max'
      if (!w.max) w.tile = zone
      remember(w)
      w.place()
      const after = el.getBoundingClientRect()
      const dx = before.x - after.x + (before.width - after.width) / 2
      const dy = before.y - after.y + (before.height - after.height) / 2
      motion(w, [
        {
          transform:
            'translate(' +
            dx +
            'px,' +
            dy +
            'px) scale(' +
            before.width / after.width +
            ',' +
            before.height / after.height +
            ')',
        },
        still,
      ])
    },
  }
  const updateFrame = ui.mountFrame(w, startDrag, lifetime.signal)
  const bar = $('.titlebar', el)
  windows.set(key, w)
  el.addEventListener('pointerdown', () => w.focus(), true)
  el.addEventListener('focusin', (e) => {
    if ((e.target as Element).matches?.('.inspector-frame')) return
    if (e.target !== el) w.lastFocus = e.target as HTMLElement
    if (current() !== w) w.focus()
  })
  function startDrag(e: PointerEvent, d: string) {
    if (!layout[key] && !(e.target as Element).closest('button')) remember(w)
    drag(w, e, d)
  }
  bar.onpointerdown = (e) => startDrag(e, '')
  bar.oncontextmenu = (e) => {
    if ((e.target as Element).closest('input,select,.web-tabs button')) return
    ui.menuAt(e, [
      ['Свернуть', () => w.hide(false), 'Minus'],
      ...(!mobile()
        ? [
            [w.max ? 'Восстановить' : 'Развернуть', w.maximize, w.max ? 'Copy' : 'Square'],
            null,
            ['Левая половина', () => w.snap('left'), 'PanelLeft', 'Alt+Shift+←'],
            ['Правая половина', () => w.snap('right'), 'PanelRight', 'Alt+Shift+→'],
            ['Расположить рядом', tileVisible, 'Columns2'],
            ['Исходный размер', w.max || w.tile ? () => w.snap(null) : null, 'RotateCcw', 'Alt+Shift+↓'],
          ]
        : []),
      null,
      ['Закрыть окно', () => w.hide(true), 'X'],
    ])
  }
  bar.ondblclick = (e) => {
    if (!(e.target as Element).closest('button')) w.maximize()
  }
  w.place()
  const prefix = 'window:' + key + ':'
  const context: WindowContext = {
    pwd,
    key,
    ordinal,
    restored,
    signal: lifetime.signal,
    isCurrent: () => current() === w,
    resizeWindow(width, height) {
      if (layout[key] || restored) return
      const area = usable()
      const rect = w.rect
      if (width !== undefined && Number.isSafeInteger(width) && width > 0)
        rect.w = clamp(width, 335, area.w)
      if (height !== undefined && Number.isSafeInteger(height) && height > 0)
        rect.h = clamp(height, 230, area.h)
      rect.x = Math.max(0, (area.w - rect.w) / 2 + offset)
      rect.y = area.y + Math.max(0, (area.h - rect.h) / 2 + offset)
      // Arrange the first pair without displacing a manually positioned window.
      const primary = windows.get(id)
      if (ordinal === 2 && primary && !primary.minimized && !primary.max && !primary.tile && !mobile()) {
        const a = primary.rect
        const gap = 16
        const total = a.w + gap + rect.w
        if (total + gap * 2 <= area.w && !layout[id]) {
          primary.packageBounds = true
          a.x = (area.w - total) / 2
          primary.place()
        }
        if (a.x + a.w + gap + rect.w <= area.w) rect.x = a.x + a.w + gap
        else if (a.x >= gap + rect.w) rect.x = a.x - gap - rect.w
      }
      w.packageBounds = true
      w.place()
    },
    detachTab(data, point) {
      const app = openApp(id, false, { spawn: true })
      const target = recent(id)
      if (target && point && !mobile()) {
        target.max = false
        target.tile = null
        target.rect.x = clamp(point.x - 100, 0, Math.max(0, innerWidth - target.rect.w))
        target.rect.y = clamp(point.y - 16, 0, innerHeight - 80)
        remember(target)
        target.place()
      }
      app?.acceptTab?.(data)
    },
    read: (name, fallback) => (restored ? read(prefix + name, fallback) : fallback),
    save: (name, value) => save(prefix + name, value),
  }
  function dispose() {
    lifetime.abort()
    if (windows.get(key) === w) windows.delete(key)
    el.remove()
  }
  try {
    w.app = (child || factories[id])($('.body', el), bar, listen, context) || {}
    return w
  } catch (error) {
    dispose()
    throw error
  }
}
export function openApp(
  id: string,
  toggle = false,
  {
    key,
    spawn = false,
    restored = false,
    pwd = root,
    child,
  }: { pwd?: string; key?: string; spawn?: boolean; restored?: boolean; child?: ProgramFactory } = {},
) {
  if (!Object.hasOwn(factories, id)) return
  const existing = key ? windows.get(key) : child || (spawn && catalog[id].multiple) ? null : recent(id)
  const w = existing || make(id, key || nextKey(id), restored, pwd, child)
  if (toggle && current() === w && w.z > 0) {
    w.hide(false)
    return
  }
  if (!w.running) {
    w.running = true
    emit('started', { id: w.key, pwd: w.pwd })
  }
  w.el.hidden = false
  w.el.inert = false

  w.place()
  if (w.minimized) {
    w.minimized = false
    motion(w, [folded(w), still])
  }
  w.focus()
  w.app.focus?.()
  return w.app
}
export function reset() {
  for (const w of windows.values()) w.hide(false)
  arrange()
  openApp('browser')
  openApp('editor')
}
export function hideAll() {
  for (const w of windows.values()) w.hide(false)
}

// The shell provides presentation once, before the first window can open.
export function initializeWindows(presentation: typeof ui) {
  if (ui) return
  ui = presentation
  stage.addEventListener('pointerdown', (e) => {
    if (e.target !== stage && !(e.target as Element).closest('.shortcut')) return
    ;(document.activeElement as HTMLElement)?.blur?.()
    background = true
    announce()
  })
  window.addEventListener('blur', () =>
    queueMicrotask(() => {
      const frame = document.activeElement
      // DevTools focuses its console asynchronously. Its pointer handler already
      // activates the window for user gestures, even inside the iframe.
      if (frame?.matches?.('.inspector-frame')) {
        const win = current()
        if (win && !win.el.contains(frame)) {
          ;(frame as HTMLElement).blur()
          win.lastFocus?.focus?.({ preventScroll: true })
        }
        return
      }
      if (frame?.tagName === 'IFRAME')
        windows.get(frame.closest<HTMLElement>('.window')?.dataset.window ?? '')?.focus()
    }),
  )

  on('arrange', arrange)
  const resize = new ResizeObserver(() => windows.forEach((w) => w.place()))
  for (const root of [stage, $('#bar'), $('#dock')]) resize.observe(root)
}
