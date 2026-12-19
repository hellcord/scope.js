// Runs in the project's sandbox. Include only domains usable in this frame.
// Loading the full library also tries to read origin storage and patch fetch.
import Chobitsu from 'chobitsu/Chobitsu'
import DOM from 'chobitsu/domains/DOM.js'
import CSS from 'chobitsu/domains/CSS.js'
import Overlay from 'chobitsu/domains/Overlay.js'
import Runtime from 'chobitsu/domains/Runtime.js'
import Page from 'chobitsu/domains/Page.js'
import DOMDebugger from 'chobitsu/domains/DOMDebugger.js'
import Input from 'chobitsu/domains/Input.js'

// The sandbox bundler may preserve the CommonJS wrapper around the constructor.
function inspectorConstructor(source: typeof Chobitsu | { default: typeof Chobitsu }) {
  return typeof source === 'function' ? source : source.default
}

export default function connect(port: MessagePort, base: string) {
  const Inspector = inspectorConstructor(Chobitsu)
  const agent = new Inspector()
  const domains: Record<string, Parameters<typeof agent.register>[1]> = {
    DOM,
    CSS,
    Overlay,
    Runtime,
    Page,
    DOMDebugger,
    Input,
  }
  for (const [name, methods] of Object.entries(domains)) agent.register(name, methods)
  // The frontend negotiates optional capabilities even in an embedded session.
  // These notifications have no associated browser process in this sandbox.
  const optional = new Set([
    'Runtime.runIfWaitingForDebugger',
    'Runtime.compileScript',
    'Runtime.discardConsoleEntries',
    'Log.startViolationsReport',
    'Log.clear',
    'Network.clearAcceptedEncodingsOverride',
    'DOM.markUndoableState',
    'DOM.pushNodeByPathToFrontend',
    'CSS.trackComputedStyleUpdates',
    'CSS.takeComputedStyleUpdates',
    'CSS.getPlatformFontsForNode',
    'Debugger.getPossibleBreakpoints',
  ])
  // Restore authored asset names in Elements. Never send embedded font,
  // image or script payloads as DOM attributes to the frontend.
  const urls = new Map<string, string>()
  for (const node of document.querySelectorAll<HTMLElement>('[data-scope-url]')) {
    const url = node.getAttribute(node.hasAttribute('href') ? 'href' : 'src')
    if (url) urls.set(url, node.dataset.scopeUrl!)
  }
  agent.setOnMessage((raw) => {
    if (!raw.includes('data:')) return port.postMessage(raw)
    const msg = JSON.parse(raw, (key, value) => {
      if (key === 'attributes' && Array.isArray(value)) {
        const attrs = []
        for (let i = 0; i < value.length; i += 2) {
          if (value[i] === 'data-scope-url') continue
          attrs.push(value[i], urls.get(value[i + 1]) ?? value[i + 1])
        }
        return attrs
      }
      if (key === 'sourceURL' && urls.has(value)) return new URL(urls.get(value)!, base).href
      return value
    })
    port.postMessage(JSON.stringify(msg))
  })
  port.onmessage = ({ data }) => {
    const { id, method } = JSON.parse(data)
    if (typeof method !== 'string') return
    const [domain, command = ''] = method.split('.')
    if (
      Object.hasOwn(domains, domain) &&
      Object.hasOwn(domains[domain], command) &&
      typeof domains[domain][command] === 'function'
    ) {
      agent.sendRawMessage(data)
    } else if (method === 'Storage.getStorageKeyForFrame') {
      port.postMessage(JSON.stringify({ id, result: { storageKey: 'null' } }))
    } else if (
      command === 'enable' ||
      command === 'disable' ||
      command.startsWith('set') ||
      optional.has(method)
    ) {
      port.postMessage(JSON.stringify({ id, result: {} }))
    } else
      port.postMessage(
        JSON.stringify({ id, error: { code: -32601, message: 'Unsupported command ' + method } }),
      )
  }
  port.postMessage('ready')
}
