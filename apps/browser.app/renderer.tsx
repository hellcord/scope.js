import { render } from 'preact'
import { memo } from 'preact/compat'
import { useLayoutEffect, useState } from 'preact/hooks'
import { Icon } from 'std:glyphs'
import type { Listen, RendererContext, SystemWindow } from 'std:windows'
import { NetworkLog } from './network-log.ts'
import { detachable } from 'std:tabs'
import { menuAt } from 'app:desktop'
import { filePicker, browserDownload, downloads } from 'app:files'
import { downloadName, downloadURL, fetchDownload } from 'std:network'
import './browser.css'
import { $, action } from 'std:dom'
import { emit } from 'std:events'
import { notify } from 'app:panel'
import { resolveAddress, fileURL, displayAddress } from 'std:resources'

import { projectDirectory } from 'std:workspace'
import { DevTools } from './devtools.ts'
import { createPanel } from './devtools-panel.ts'
import { createSearch } from './browser-search.ts'
import { documentFor, projectURL, response } from './preview.ts'

import type { NetworkEntry } from './network-log.ts'
import type { Server } from './preview.ts'
import type { InspectedTab } from './devtools.ts'
export type Tab = InspectedTab & {
  history: string[]
  index: number
  dev: boolean
  local?: boolean
  error?: string
  loading?: boolean
  dismiss?: boolean
  timer?: number
  id: number
  task?: AbortController
}
type SavedTabs = {
  tabs: Array<Pick<Tab, 'url' | 'dev' | 'history' | 'index'> & { panel: string | number }>
  index: number
}
function Tool({
  action,
  label,
  icon,
  size,
}: {
  action: string
  label: string
  icon: string
  size?: number
}) {
  return (
    <button type="button" data-action={action} aria-label={label} title={label}>
      <Icon name={icon} size={size} />
    </button>
  )
}

function SearchBox() {
  return (
    <div class="page-search" hidden>
      <input
        aria-label="Найти на странице"
        placeholder="Найти на странице"
        maxLength={256}
        type="search"
      />
      <small role="status" />
      <Tool action="prevMatch" label="Назад" icon="ArrowLeft" size={14} />
      <Tool action="nextMatch" label="Далее" icon="ArrowRight" size={14} />
      <Tool action="hideSearch" label="Закрыть" icon="X" size={14} />
    </div>
  )
}

type Toolbar = { loading: boolean; right: boolean; origin: string }

function Address({ loading, right, origin }: Toolbar) {
  return (
    <form class="address">
      <Tool action="back" label="Назад" icon="ArrowLeft" />
      <Tool action="next" label="Вперёд" icon="ArrowRight" />
      <Tool
        action="reload"
        label={loading ? 'Остановить загрузку' : 'Обновить'}
        icon={loading ? 'X' : 'RotateCw'}
        size={14}
      />
      <label>
        <Icon name="Globe" size={14} />
        <input aria-label="Адрес" spellcheck={false} placeholder="Домен, localhost:3000 или fs:///" />
      </label>
      <Tool action="choose" label="Открыть файл" icon="FolderOpen" />
      <Tool
        action="server"
        label={origin ? 'Остановить ' + origin : 'Открыть папку на виртуальном localhost'}
        icon={origin ? 'Minus' : 'Play'}
        size={14}
      />
      <Tool action="live" label="Обновлять при сохранении" icon="Activity" size={15} />
      <Tool
        action="dockTools"
        label={right ? 'Закрепить снизу' : 'Закрепить справа'}
        icon={right ? 'PanelBottom' : 'PanelRight'}
        size={15}
      />
      <Tool action="devtools" label="DevTools (F12)" icon="CodeXml" />
      <a
        class="open-site"
        target="_blank"
        rel="noopener noreferrer"
        title="Открыть в браузере"
        aria-label="Открыть в браузере"
        hidden
      >
        <Icon name="ArrowUpRightFromSquare" size={14} />
      </a>
    </form>
  )
}

// Page and DevTools iframes are live browsing contexts. Moving or replacing
// them during a toolbar update would reset their navigation and debugger.
const Viewport = memo(function Viewport() {
  return (
    <>
      <div class="viewport">
        <div class="guest">
          <div class="guest-message" role="status">
            Загрузка…
          </div>
          <div class="site-hint" hidden>
            Сайт не отображается?{' '}
            <a target="_blank" rel="noopener noreferrer">
              Открыть в браузере
            </a>
            <Tool action="dismiss" label="Скрыть" icon="X" />
          </div>
        </div>
        <div class="devtools" hidden>
          <div class="split" role="separator" aria-label="Размер DevTools" tabIndex={0} />
          <div class="devtools-status">
            <span role="status" />
            <button hidden>Повторить</button>
          </div>
        </div>
        <SearchBox />
      </div>
      <div class="start-page" hidden />
    </>
  )
})

export default function Browser({ root, bar, listen, ctx, controls, signal }: SystemWindow) {
  const [toolbar, setToolbar] = useState<Toolbar>({ loading: false, right: false, origin: '' })
  useLayoutEffect(() => {
    const { close, ...api } = browserApp(root, bar, listen, { ...ctx, signal }, (patch) =>
      setToolbar((prev) => ({ ...prev, ...patch })),
    )
    Object.assign(controls, api)
    return close
  }, [root, bar, listen, ctx, controls, signal])
  return (
    <>
      <Address {...toolbar} />
      <Viewport />
    </>
  )
}

export function browserApp(
  el: HTMLElement,
  bar: HTMLElement,
  listen: Listen,
  ctx: RendererContext,
  toolbar: (patch: Partial<Toolbar>) => void,
) {
  const tools = $('.tools', bar)
  render(
    <>
      <div class="web-tabs" />
      <Tool action="tab" label="Новая вкладка" icon="Plus" />
    </>,
    tools,
  )
  const address = $<HTMLInputElement>('.address input', el),
    head = $('.web-tabs', bar),
    area = $<HTMLElement & { moveBefore?: (node: Node, before: Node | null) => void }>('.guest', el),
    status = $('.guest-message', el),
    home = $('.start-page', el)
  let directory = ctx.read('directory', projectDirectory)
  listen('root', (dir) => {
    directory = dir
    ctx.save('directory', dir)
  })
  const tabs: Tab[] = []
  let tab!: Tab,
    server = ctx.read<Server>('staticPreview', null)
  const site = $<HTMLAnchorElement>('.open-site', el)
  const hint = $('.site-hint', el)
  const post = (kind: string, value: unknown) =>
    tab.frame?.contentWindow?.postMessage({ kind, value }, '*')
  const inspector = createPanel(
    el,
    () => tab,
    () => persist(),
    ctx.signal,
    (right) => toolbar({ right }),
  )
  const search = createSearch(
    el,
    () => tab.frame?.focus(),
    (query) => post('find', query),
  )
  const persist = () =>
    ctx.save('browserTabs', {
      tabs: tabs.map(({ url, dev, panel, history, index }) => ({
        url,
        dev,
        panel,
        history,
        index,
      })),
      index: tabs.indexOf(tab),
    })
  let live = ctx.read('liveReload', true)
  const liveButton = action(el, 'live')
  function updateLiveButton() {
    liveButton.setAttribute('aria-pressed', String(live))
    liveButton.classList.toggle('active', live)
  }
  updateLiveButton()
  listen('file', ({ path }) => {
    for (const t of tabs) {
      if (!live || !t.local || !t.url) continue
      const url = new URL(t.url)
      if (!['fs.localhost'].includes(url.hostname) && server?.origin !== url.origin) continue
      const base = server?.origin === url.origin ? server.root : ''
      if (!t.network.dependsOn(base, path)) continue
      clearTimeout(t.timer)
      t.timer = setTimeout(() => {
        if (live) load(t, url)
      }, 500)
    }
  })
  function update(t: Tab) {
    drawTabs()
    if (t !== tab) return
    if (document.activeElement !== address) address.value = displayAddress(t.url)
    action(el, 'back').disabled = t.index < 1
    action(el, 'next').disabled = t.index >= t.history.length - 1
    const reload = action(el, 'reload')
    reload.disabled = !t.url
    toolbar({ loading: !!t.loading })
    liveButton.hidden = !t.local
    site.hidden = !t.url || !!t.local
    hint.hidden = site.hidden || !!t.dismiss
    if (!site.hidden) site.href = $<HTMLAnchorElement>('a', hint).href = t.url
    home.hidden = !!t.url
    area.hidden = !t.url

    status.textContent = t.error || (t.loading && t.local ? 'Загрузка…' : '')
    status.hidden = !status.textContent
    $('.viewport', el).hidden = !t.url
  }
  function select(t: Tab) {
    search.hide()
    tab = t
    address.value = displayAddress(t.url)
    for (const other of tabs) {
      if (other.frame) other.frame.hidden = other !== t
    }
    update(t)
    inspector.show()
    t.button?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    persist()
  }
  function detachTab(t: Tab | undefined, point?: { x: number; y: number }) {
    if (!t || !tabs.includes(t)) return
    clearTimeout(t.timer)
    ctx.detachTab({ t, server, directory, live }, point)
    removeTab(t)
  }
  detachable(
    head,
    'button',
    (button: HTMLElement, point: { x: number; y: number }) =>
      detachTab(
        tabs.find((t) => t.button === button),
        point,
      ),
    ctx.signal,
  )
  let nextId = 0
  function add(url = '', dev = false, panel = 'elements', existing?: Tab) {
    const t: Tab = existing || {
      id: 0,
      url: '',
      title: '',
      history: [],
      index: -1,
      panel,
      dev,
      network: new NetworkLog(),
    }
    t.id = ++nextId
    tabs.push(t)
    if (existing && t.frame && area.moveBefore) {
      area.moveBefore(t.frame, area.firstChild)
      watchFrame(t, t.frame)
      t.inspection?.move(inspector, () => load(t, new URL(t.url)))
    } else if (existing && (t.frame || t.loading)) {
      discard(t)
      url = t.url
    }
    select(t)
    if (url) navigate(url)
  }
  function tabMenu(t: Tab, e: MouseEvent) {
    menuAt(e, [
      ['Новая вкладка', () => add(), 'Plus'],
      ['Перенести вкладку в новое окно', () => detachTab(t), 'PanelsTopLeft'],
      ['Дублировать вкладку', () => add(t.url), 'Copy'],
      ['Загрузить по ссылке…', () => download(t.url), 'Download'],
      [
        'Обновить',
        t.url
          ? () => {
              select(t)
              commands.reload()
            }
          : null,
        'RefreshCw',
      ],
      null,
      ['Закрыть вкладку', () => close(t), 'X'],
      [
        'Закрыть другие вкладки',
        tabs.length > 1
          ? () => {
              select(t)
              for (const other of [...tabs]) if (other !== t) close(other)
            }
          : null,
        'PanelsTopLeft',
      ],
    ])
  }
  function drawTabs() {
    render(
      <>
        {tabs.map((t) => {
          const label =
            t.title ||
            (t.url && !t.local ? new URL(t.url).hostname : displayAddress(t.url)) ||
            'Новая вкладка'
          return (
            <button
              key={t.id}
              ref={(node) => {
                if (node) t.button = node
              }}
              title={label}
              class={[t === tab && 'selected', t.loading && 'loading'].filter(Boolean).join(' ')}
              aria-pressed={t === tab}
              onClick={(e) => ((e.target as Element).closest('i') ? close(t) : select(t))}
              onContextMenu={(e) => tabMenu(t, e)}
              onAuxClick={(e) => {
                if (e.button === 1) close(t)
              }}
            >
              <Icon name="Globe" size={13} />
              <span>{label}</span>
              <i title="Закрыть вкладку">
                <Icon name="X" size={13} />
              </i>
            </button>
          )
        })}
      </>,
      head,
    )
  }
  function discard(t: Tab) {
    clearTimeout(t.timer)
    t.inspection?.close()
    t.inspection = null
    t.task?.abort()
    t.frame?.remove()
    t.frame = null
  }
  function close(t: Tab) {
    if (!tabs.includes(t)) return
    const restoreFocus = t.button === document.activeElement || t.frame === document.activeElement
    discard(t)
    removeTab(t)
    if (restoreFocus && tabs.length) tab.button?.focus()
  }
  function removeTab(t: Tab) {
    const i = tabs.indexOf(t)
    if (i < 0) return
    tabs.splice(i, 1)
    if (!tabs.length) {
      persist()
      emit('control', ['close', ctx.key])
      return
    }
    if (t === tab) select(tabs[Math.min(i, tabs.length - 1)])
    else {
      drawTabs()
      persist()
    }
  }
  function log(t: Tab, item: NetworkEntry) {
    t.network.add(item)
    t.inspection?.request(item)
  }
  function watchFrame(t: Tab, frame: HTMLIFrameElement) {
    frame.onload = () => {
      if (t.frame !== frame) return
      t.loading = false
      update(t)
      if (t.local) {
        t.inspection?.close()
        t.inspection = new DevTools(t, inspector, () => load(t, new URL(t.url)))
      }
      if (t === tab) inspector.show()
    }
  }
  async function load(t: Tab, url: URL, depth = 0): Promise<void> {
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.origin === location.origin
    )
      return notify('Проверьте адрес')
    if (t === tab) {
      search.hide()
      address.value = displayAddress(url.href)
    }
    discard(t)
    const task = (t.task = new AbortController())
    Object.assign(t, {
      url: url.href,
      local: !!projectURL(url, server),
      title: '',
      error: '',
      loading: true,
      dismiss: false,
      network: new NetworkLog(),
    })
    if (t.history[t.index] !== url.href) t.history.splice(++t.index, Infinity, url.href)
    if (t.history.length > 100) {
      t.history.shift()
      t.index--
    }
    if (!t.local) t.dev = false
    if (t === tab) {
      search.hide()
      inspector.show()
    }
    update(t)
    persist()
    try {
      const frame = document.createElement('iframe')
      frame.title = 'Просмотр страницы'
      frame.referrerPolicy = 'no-referrer'
      frame.setAttribute(
        'sandbox',
        t.local
          ? 'allow-scripts allow-forms allow-modals'
          : 'allow-scripts allow-forms allow-same-origin',
      )
      watchFrame(t, frame)
      if (t.local) {
        const doc = await documentFor(
          url,
          server,
          (item) => {
            if (!task.signal.aborted) log(t, item)
          },
          task.signal,
        )
        if (task.signal.aborted) return
        if (doc.redirect !== undefined) {
          if (depth === 5) throw Error('Слишком много перенаправлений')
          return load(t, new URL(doc.redirect), depth + 1)
        }
        frame.srcdoc = doc.html
      } else {
        frame.credentialless = true
        // YouTube embeds require client identification via Referer (player error 153).
        if (
          (url.origin === 'https://www.youtube.com' ||
            url.origin === 'https://www.youtube-nocookie.com') &&
          url.pathname.startsWith('/embed/')
        ) {
          frame.referrerPolicy = 'strict-origin'
        }
        frame.src = url.href
      }
      frame.hidden = t !== tab
      t.frame = frame
      area.prepend(frame)
    } catch (e) {
      if (task.signal.aborted) return
      t.error = String(e)
      t.loading = false
      if (t === tab) inspector.show()
      update(t)
    }
  }
  function navigate(value: string, fromAddress = false) {
    if (!value?.trim()) {
      if (fromAddress) {
        address.value = displayAddress(tab.url)
        address.select()
      }
      return
    }
    try {
      const url = new URL(resolveAddress(value, tab.url || undefined))
      if (url.origin === location.origin) throw Error()
      if (fromAddress) address.blur()
      return load(tab, url)
    } catch {
      if (fromAddress) address.select()
      notify('Проверьте адрес')
    }
  }
  function preview(path: string, run = true) {
    const script = run && /\.[cm]?js$/i.test(path)
    const url = fileURL(path) + (script ? '?__run' : '')
    const target = tabs.find((t) => t.url === url) ?? (!tab.url ? tab : null)
    if (!target) return script ? add(url, true, 'console') : add(url)
    if (script) {
      target.dev = true
      target.panel = 'console'
    }
    if (target !== tab) select(target)
    return navigate(url)
  }
  function history(delta: number) {
    const href = tab.history[tab.index + delta]
    if (!href) return
    tab.index += delta
    return load(tab, new URL(href))
  }
  function serverButton() {
    const button = action(el, 'server')
    button.classList.toggle('active', !!server)
    toolbar({ origin: server?.origin ?? '' })
  }
  serverButton()
  const actions = {
    back: () => history(-1),
    next: () => history(1),
    devtools: inspector.toggle,
    dockTools: inspector.dock,
    live: () => {
      live = !live
      updateLiveButton()
      ctx.save('liveReload', live)
    },
    reload: () => {
      if (!tab.loading) return navigate(tab.url)
      discard(tab)
      tab.loading = false
      tab.error = 'Загрузка остановлена'
      inspector.show()
      update(tab)
    },
    dismiss: () => {
      tab.dismiss = true
      hint.hidden = true
    },
    server: () => {
      const old = server
      server = old ? null : { origin: 'http://localhost:8080', root: directory }
      ctx.save('staticPreview', server)
      serverButton()
      if (server) add(server.origin + '/')
      else
        for (const t of tabs)
          if (t.url && new URL(t.url).origin === old?.origin) {
            discard(t)
            t.error = 'Статический сервер остановлен'
            t.loading = false
            update(t)
          }
    },
  }
  for (const [name, handle] of Object.entries(actions)) {
    action(el, name).addEventListener('click', handle, { signal: ctx.signal })
  }
  action(bar, 'tab').addEventListener(
    'click',
    () => {
      add()
      address.focus()
    },
    { signal: ctx.signal },
  )
  address.onfocus = () => address.select()
  address.form!.onsubmit = (e) => {
    e.preventDefault()
    navigate(address.value, true)
  }
  const picker = filePicker(el, action(el, 'choose'), (path: string) => navigate(fileURL(path)), {
    signal: ctx.signal,
    accept: (path) => path !== null,
  })
  function download(initial: string, name = '') {
    const source = server
    return browserDownload(initial, async (value, signal, progress) => {
      const url = downloadURL(value)
      const filename =
        value === initial && typeof name === 'string' && name ? downloadName({ pathname: name }) : null
      if (!projectURL(url, source)) {
        const remote = await fetchDownload(value, signal, progress)
        if (filename) remote.name = filename
        return remote
      }
      progress('Загрузка…')
      const result = await response(url, source, () => {})
      signal.throwIfAborted()
      if (result.status >= 400) throw Error('HTTP ' + result.status)
      return {
        data: result.body,
        name: filename || downloadName(url, result.headers['content-disposition']),
      }
    })
  }
  const commands = {
    fetch: () =>
      download(
        address.value === displayAddress(tab.url)
          ? tab.url
          : /^https?:\/\//i.test(address.value)
            ? address.value
            : '',
      ),
    downloads: () => emit('open-directory', downloads),
    open: picker.file,
    quick: picker.quick,
    address: () => {
      address.focus()
      address.select()
    },
    newTab: () => action(bar, 'tab').click(),
    closeTab: () => close(tab),
    detachTab: () => detachTab(tab),
    nextTab: (delta: number) => select(tabs[(tabs.indexOf(tab) + delta + tabs.length) % tabs.length]),
    back: () => history(-1),
    forward: () => history(1),
    reload: () => action(el, 'reload').click(),
    find: () => {
      if (tab.local) search.show()
    },
    devtools: () => action(el, 'devtools').click(),
    server: () => action(el, 'server').click(),
  }
  function shortcut(code: string, shift = false) {
    if (code === 'KeyW' && shift) return emit('control', ['close', ctx.key])
    if (code === 'ArrowLeft') commands.back()
    if (code === 'ArrowRight') commands.forward()
    if (code === 'KeyT') commands.newTab()
    if (code === 'KeyW') commands.closeTab()
    if (code === 'KeyO') commands.open()
    if (code === 'KeyN') emit('new-window', 'browser')
    if (code === 'Tab') commands.nextTab(shift ? -1 : 1)

    if (code === 'KeyF' && tab.local) search.show()
    if (code === 'KeyL') {
      address.focus()
      address.select()
    }
    if (code === 'KeyP') picker.quick()
    if (code === 'F12') action(el, 'devtools').click()
    if (['KeyR', 'F5'].includes(code)) action(el, 'reload').click()
  }
  el.parentElement?.addEventListener(
    'keydown',
    (e) => {
      if (e.defaultPrevented) return
      if (e.key === 'Escape') {
        if (search.visible()) {
          search.hide()
          tab.frame?.focus()
        } else if (e.target === address) {
          address.value = displayAddress(tab.url)
          address.select()
        } else if (tab.loading) action(el, 'reload').click()
        else return
      } else if (e.altKey && ['ArrowLeft', 'ArrowRight'].includes(e.key))
        history(e.key === 'ArrowLeft' ? -1 : 1)
      else if (
        ['F5', 'F12'].includes(e.code) ||
        ((e.metaKey || e.ctrlKey) && ['KeyL', 'KeyR', 'KeyF'].includes(e.code))
      )
        shortcut(e.code)
      else return
      e.preventDefault()
    },
    { signal: ctx.signal },
  )
  head.onwheel = (e) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) head.scrollLeft += e.deltaY
  }
  async function receive(e: MessageEvent) {
    const m = e.data?.scope
    if (!m || e.origin !== 'null') return
    const t = tabs.find((t) => t.local && t.frame?.contentWindow === e.source)
    if (!t) return
    if (m.kind === 'title') {
      t.title = String(m.title).slice(0, 160)
      update(t)
    }
    if (m.kind === 'fetch') {
      let value
      try {
        const target = new URL(m.url)
        if (target.origin !== new URL(t.url).origin) throw Error('Другой источник')
        value = await response(
          target,
          server,
          (item) => {
            if (t.frame?.contentWindow === e.source) log(t, item)
          },
          m,
        )
      } catch (error) {
        value = { error: String(error) }
      }
      if (t.frame?.contentWindow === e.source)
        t.frame?.contentWindow?.postMessage({ kind: 'response', id: m.id, value }, '*')
    }
    if (t !== tab) return
    if (m.kind === 'download' && typeof m.url === 'string' && /^https?:\/\//i.test(m.url))
      download(m.url, m.name)
    if (m.kind === 'link' && typeof m.url === 'string' && /^https?:\/\//i.test(m.url))
      m.newTab ? add(m.url) : navigate(m.url)
    if (m.kind === 'focus') el.closest('.window')?.dispatchEvent(new Event('focusin'))
    if (m.kind === 'found') search.result(m.found)
    if (m.kind === 'key' && ctx.isCurrent() && document.activeElement === t.frame)
      shortcut(m.code, m.shift)
    if (m.kind === 'video' && document.activeElement === t.frame) emit('video-key', m.code)
  }
  window.addEventListener('message', receive, { signal: ctx.signal })
  const saved = ctx.read<SavedTabs | null>('browserTabs', null)
  if (saved?.tabs?.length) {
    for (const entry of saved.tabs) {
      const panel =
        typeof entry.panel === 'string' &&
        ['elements', 'sources', 'network', 'console', 'resources'].includes(entry.panel)
          ? entry.panel
          : entry.panel === 0
            ? 'console'
            : 'elements'
      add(entry.url, entry.dev, panel)
      if (Array.isArray(entry.history)) {
        tab.history = entry.history
        tab.index = entry.index
      }
    }
    select(tabs[saved.index] || tabs[0])
  } else add()
  return {
    commands,
    acceptTab(data: { t: Tab; server: Server; directory: string; live: boolean }) {
      const blank = tab
      server = data.server
      directory = data.directory
      live = data.live
      updateLiveButton()
      ctx.save('staticPreview', server)
      ctx.save('directory', directory)
      ctx.save('liveReload', live)
      serverButton()
      add('', false, 'elements', data.t)
      close(blank)
    },
    description: () => tab.title || displayAddress(tab.url),
    focus() {
      if (!tab.url) address.focus()
    },
    snapshot: () => ({ url: tab.url, server }),
    restore(snapshot: { server: Server; url: string }) {
      server = snapshot.server
      ctx.save('staticPreview', server)
      serverButton()
      if (tab.url !== snapshot.url) this.show(snapshot.url)
    },
    navigate,
    preview,
    show(url: string) {
      const found = tabs.find((t) => t.url === url)
      if (found) select(found)
      else add(url)
    },
    address: () => tab.url,
    close() {
      search.hide()
      for (const t of tabs) discard(t)
      render(null, head)
      render(null, tools)
    },
  }
}
