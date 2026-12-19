import { emit, on } from 'std:events'
import { prefs } from 'app:settings'

import type { NetworkEntry } from './network-log.ts'
const kind = (mime: string) => {
  if (mime.includes('javascript')) return 'Script'
  if (mime.includes('text/css')) return 'Stylesheet'
  if (mime.startsWith('image/')) return 'Image'
  if (mime.includes('html')) return 'Document'
  if (mime.includes('font')) return 'Font'
  return 'Fetch'
}

// Chii's embedded transport expects a parent on its own origin. Only this instance
// can relay inspector requests into its page's sandbox over the private port.
import type { createPanel } from './devtools-panel.ts'
import type { NetworkLog } from './network-log.ts'
export type InspectedTab = {
  url: string
  frame?: HTMLIFrameElement | null
  button?: HTMLElement
  panel: string
  title: string
  network: NetworkLog
  inspection?: DevTools | null
}
type LegacyModules = {
  'ui/legacy/legacy.js': {
    InspectorView: {
      InspectorView: { instance(): { tabbedPane: EventTarget & { selectedTabId: string } } }
    }
    ViewManager: { ViewManager: { instance(): { showView(id: string): Promise<void> } } }
  }
  'core/common/common.js': {
    Settings: {
      Settings: {
        instance(): { createSetting(name: string, value: string): { set(value: string): void } }
      }
    }
  }
  'ui/legacy/theme_support/theme_support.js': {
    ThemeSupport: { instance(): { applyTheme(doc: Document): void } }
  }
}
export class DevTools {
  tab: InspectedTab
  layout: ReturnType<typeof createPanel>
  reload: () => void
  url: URL
  life: AbortController
  seq: number
  started = false
  timeout?: number
  port!: MessagePort
  frame!: HTMLIFrameElement
  focusLife?: AbortController
  loaded = false
  connected = false
  activating = false
  ready = false
  error = ''
  scripts: NetworkLog['entries'] = []
  network = false
  constructor(tab: InspectedTab, panel: ReturnType<typeof createPanel>, reload: () => void) {
    this.tab = tab
    this.layout = panel
    this.reload = reload
    this.url = new URL(tab.url)
    this.life = new AbortController()
    this.seq = 0
  }

  show() {
    if (this.started) return
    this.started = true
    const { signal } = this.life
    this.timeout = setTimeout(() => this.failed(), 12000)
    const { port1, port2 } = new MessageChannel()
    this.port = port1
    port1.onmessage = ({ data }) => {
      if (signal.aborted) return
      if (data === 'ready') this.mount()
      else if (data === 'failed') this.failed()
      else if (typeof data === 'string') this.frame?.contentWindow?.postMessage(data, location.origin)
    }
    this.tab.frame?.contentWindow?.postMessage({ kind: 'inspector' }, '*', [port2])
  }
  move(layout: ReturnType<typeof createPanel>, reload: () => void) {
    this.layout = layout
    this.reload = reload
    if (this.frame) {
      if ('moveBefore' in layout.panel && typeof layout.panel.moveBefore === 'function')
        layout.panel.moveBefore(this.frame, null)
      else layout.panel.append(this.frame)
      this.bindFocus()
    }
  }
  bindFocus() {
    this.focusLife?.abort()
    this.focusLife = new AbortController()
    const signal = AbortSignal.any([this.life.signal, this.focusLife.signal])
    const { frame } = this
    const panel = this.layout.panel
    const owner = panel.closest<HTMLElement>('.window')
    const syncFocus = () => {
      frame.inert = !owner?.classList.contains('focused') && !panel.matches(':hover')
    }
    on('focus-window', syncFocus, signal)
    // Chii can focus its iframe asynchronously during startup, even when
    // inert. Do not interrupt a query or address being typed in the owner.
    owner?.addEventListener(
      'focusout',
      (event) => {
        const input = event.target as HTMLInputElement
        if (!input.matches('input') || event.relatedTarget || panel.matches(':hover')) return
        queueMicrotask(() => {
          if (!signal.aborted && document.activeElement === frame) input.focus()
        })
      },
      { signal },
    )
    panel.addEventListener(
      'pointerenter',
      () => {
        frame.inert = false
      },
      { signal },
    )
    panel.addEventListener('pointerleave', syncFocus, { signal })
    syncFocus()
  }
  mount() {
    const { signal } = this.life
    const frame = (this.frame = document.createElement('iframe'))
    frame.className = 'inspector-frame'
    frame.title = 'DevTools'
    // Chromium's console may request focus after async initialization.
    // Keep an inactive inspector inert until the pointer enters its panel.
    this.bindFocus()
    // The distributed Chii frontend contains only en-US and zh.
    try {
      localStorage.setItem('uiTheme', JSON.stringify(prefs.light ? 'default' : 'dark'))
      if (localStorage.getItem('disableLocaleInfoBar') === null)
        localStorage.setItem('disableLocaleInfoBar', 'true')
    } catch {}
    frame.onload = () => {
      this.loaded = true
      this.activate()
      frame.contentDocument?.addEventListener(
        'keydown',
        (e) => {
          if (e.code === 'F12') {
            e.preventDefault()
            this.layout.toggle()
          } else if (e.code === 'F5' || ((e.ctrlKey || e.metaKey) && e.code === 'KeyR')) {
            e.preventDefault()
            this.reload()
          } else if (
            e.code === 'F8' ||
            (e.altKey && /^(Digit[1-9]|BracketLeft|BracketRight)$/.test(e.code))
          ) {
            e.preventDefault()
            emit('video-key', e.code)
          }
        },
        { capture: true, signal },
      )
      frame.contentDocument?.addEventListener(
        'pointerdown',
        () => {
          this.layout.panel.closest<HTMLElement>('.window')?.dispatchEvent(new Event('focusin'))
        },
        { capture: true, signal },
      )
    }
    frame.src = __DEVTOOLS__ + '/chii_app.html#?embedded=' + encodeURIComponent(location.origin)
    frame.hidden = !this.tab.button?.classList.contains('selected')
    window.addEventListener(
      'message',
      (e) => {
        if (
          e.origin === location.origin &&
          e.source === frame.contentWindow &&
          typeof e.data === 'string'
        )
          this.receive(e.data)
      },
      { signal },
    )
    this.layout.panel.append(frame)
  }
  async activate() {
    if (!this.loaded || !this.connected || this.activating) return
    this.activating = true
    const { signal } = this.life
    try {
      const win = this.frame.contentWindow as Window & {
        runtime: { loadLegacyModule<K extends keyof LegacyModules>(path: K): Promise<LegacyModules[K]> }
      }
      const ui = await win.runtime.loadLegacyModule('ui/legacy/legacy.js')
      if (signal.aborted) return
      const common = await win.runtime.loadLegacyModule('core/common/common.js')
      const { ThemeSupport } = await win.runtime.loadLegacyModule(
        'ui/legacy/theme_support/theme_support.js',
      )
      if (signal.aborted) return
      const theme = common.Settings.Settings.instance().createSetting('uiTheme', 'systemPreferred')
      const apply = () => {
        theme.set(prefs.light ? 'default' : 'dark')
        ThemeSupport.instance().applyTheme(win.document)
      }
      apply()
      on('settings', apply, signal)
      const tabs = ui.InspectorView.InspectorView.instance().tabbedPane
      if (tabs.selectedTabId !== this.tab.panel)
        await ui.ViewManager.ViewManager.instance().showView(this.tab.panel)
      if (signal.aborted) return
      const changed = () => {
        this.tab.panel = tabs.selectedTabId
        this.layout.persist()
      }
      tabs.addEventListener('TabSelected', changed)
      signal.addEventListener('abort', () => tabs.removeEventListener('TabSelected', changed), {
        once: true,
      })
      this.ready = true
      clearTimeout(this.timeout)
      this.layout.show()
    } catch (error) {
      if (!signal.aborted) {
        console.warn(error)
        this.failed()
      }
    }
  }
  failed() {
    if (this.life.signal.aborted) return
    this.close()
    this.error = 'Не удалось подключить DevTools'
    this.layout.show()
  }
  retry() {
    this.tab.inspection = new DevTools(this.tab, this.layout, this.reload)
    this.layout.show()
  }
  close() {
    clearTimeout(this.timeout)
    this.life.abort()
    this.port?.close()
    this.frame?.remove()
  }
  send(data: unknown) {
    this.frame?.contentWindow?.postMessage(JSON.stringify(data), location.origin)
  }
  event(method: string, params: unknown) {
    this.send({ method, params })
  }
  resource(item: NetworkEntry) {
    return {
      url: new URL(item.path, this.url).href,
      mimeType: item.type.split(';')[0],
      type: kind(item.type),
    }
  }
  request(item: NetworkEntry) {
    if (!this.network) return
    const requestId = 'scope-' + ++this.seq
    const { url, mimeType, type } = this.resource(item)
    const common = { requestId, loaderId: 'scope', frameId: '1', type }
    item.requestId = requestId
    this.event('Network.requestWillBeSent', {
      ...common,
      documentURL: this.url.href,
      request: { url, method: item.method, headers: item.requestHeaders || {} },
      timestamp: item.started / 1000,
      wallTime: (performance.timeOrigin + item.started) / 1000,
      initiator: { type: 'other' },
    })
    const timestamp = item.finished / 1000
    const encodedDataLength = item.size
    this.event('Network.responseReceived', {
      ...common,
      timestamp,
      response: {
        url,
        status: item.status,
        statusText: '',
        headers: item.headers || { 'Content-Type': item.type },
        mimeType,
        encodedDataLength,
      },
    })
    this.event('Network.loadingFinished', { requestId, timestamp, encodedDataLength })
  }
  receive(raw: string) {
    let msg
    try {
      msg = JSON.parse(raw)
    } catch {
      return
    }
    if (!msg || !Number.isInteger(msg.id) || typeof msg.method !== 'string') return
    this.connected = true
    this.activate()
    const { id, method, params = {} } = msg
    const reply = (result = {}) => this.send({ id, result })
    const { tab, url } = this
    const title = tab.title
    // A srcdoc has no visible URL or browser-side loader. Use the actual project
    // resources, before their transformation into sandbox-safe data URIs.
    switch (method) {
      case 'Page.getNavigationHistory':
        return reply({
          currentIndex: 0,
          entries: [{ id: 0, title, url: url.href, userTypedURL: url.href, transitionType: 'link' }],
        })
      case 'Page.getResourceTree':
        return reply({
          frameTree: {
            frame: {
              id: '1',
              loaderId: 'scope',
              mimeType: 'text/html',
              securityOrigin: url.origin,
              url: url.href,
            },
            resources: tab.network.entries.slice(1).map((item) => this.resource(item)),
          },
        })
      case 'Page.reload':
        reply()
        return this.reload()
      case 'Page.getResourceContent': {
        const file = tab.network.entries.find((item) => this.resource(item).url === params.url)
        return reply({ content: file?.body || '', base64Encoded: false })
      }
      case 'Debugger.enable':
        this.scripts = tab.network.entries.filter(
          (item) => kind(item.type) === 'Script' && item.body != null,
        )
        this.scripts.forEach((item, i) => {
          const lines = (item.body ?? '').split('\n')
          this.event('Debugger.scriptParsed', {
            scriptId: String(i + 2),
            url: this.resource(item).url,
            executionContextId: 1,
            startColumn: 0,
            startLine: 0,
            endLine: lines.length - 1,
            endColumn: lines[lines.length - 1].length,
            scriptLanguage: 'JavaScript',
          })
        })
        return reply({ debuggerId: 'scope' })
      case 'Debugger.getScriptSource':
        return reply({ scriptSource: this.scripts?.[+params.scriptId - 2]?.body || '' })
      case 'Network.enable':
        if (!this.network) {
          this.network = true
          for (const item of tab.network.entries) this.request(item)
        }
        break
      case 'Network.getResponseBody': {
        if (typeof params.requestId !== 'string' || !params.requestId.startsWith('scope-')) break
        const item = tab.network.entries.find((r) => r.requestId === params.requestId)
        if (!item) return this.send({ id, error: { code: -32000, message: 'Response evicted' } })
        return reply({ body: item.body || '', base64Encoded: false })
      }
    }
    this.port.postMessage(raw)
  }
}
