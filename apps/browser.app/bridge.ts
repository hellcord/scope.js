import connect from './inspector-agent.ts'

// Only the current parent can transfer the inspector's private port.
const base = document.currentScript?.dataset.base ?? document.baseURI
const post = (data: unknown) => parent.postMessage({ scope: data }, '*')
const pending = new Map<
  number,
  { resolve: (value: Response) => void; reject: (reason: unknown) => void }
>()
const nativeFetch = window.fetch
let nonce = 0
window.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input, base)
  if (url.origin !== new URL(base).origin) return nativeFetch(input, init)
  const req = new Request(input instanceof Request ? input : url, init)
  const id = ++nonce
  const payload = req.body ? await req.arrayBuffer() : null
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    post({
      kind: 'fetch',
      url: url.href,
      method: req.method,
      headers: Object.fromEntries(req.headers),
      payload,
      id,
    })
  })
}
addEventListener('message', async (e) => {
  if (e.source !== parent) return
  const { kind, value, id } = e.data || {}
  if (kind === 'inspector' && e.ports[0]) return connect(e.ports[0], base)
  if (kind === 'response') {
    const task = pending.get(id)
    if (!task) return
    pending.delete(id)
    try {
      if (value.error) throw Error(value.error)
      task.resolve(new Response([204, 205, 304].includes(value.status) ? null : value.body, value))
    } catch (error) {
      task.reject(error)
    }
  }
  if (kind === 'find')
    post({ kind: 'found', found: window.find(value.term, false, value.backwards, true) })
})
addEventListener('DOMContentLoaded', () => {
  const title = () => post({ kind: 'title', title: document.title })
  title()
  new MutationObserver(title).observe(document.head, {
    subtree: true,
    childList: true,
    characterData: true,
  })
})
addEventListener('pointerdown', () => post({ kind: 'focus' }), true)
window.addEventListener('click', (e) => {
  const a = (e.target as Element).closest<HTMLAnchorElement>('a[href]')
  if (!a || e.defaultPrevented) return
  const href = a.getAttribute('href') ?? ''
  if (href.startsWith('#')) return
  e.preventDefault()
  const url = new URL(href, base)
  if (a.hasAttribute('download')) {
    if (e.isTrusted && ['http:', 'https:'].includes(url.protocol))
      post({ kind: 'download', url: url.href, name: a.download })
    return
  }
  if (['http:', 'https:'].includes(url.protocol))
    post({ kind: 'link', url: url.href, newTab: a.target === '_blank' || e.metaKey || e.ctrlKey })
})
window.addEventListener(
  'keydown',
  (e) => {
    if (
      e.isTrusted &&
      (['F8', 'Escape'].includes(e.code) ||
        (e.altKey && /^(Digit[1-9]|BracketLeft|BracketRight)$/.test(e.code)))
    ) {
      e.preventDefault()
      post({ kind: 'video', code: e.code })
    }
    if (
      ['F5', 'F12'].includes(e.code) ||
      (e.altKey &&
        ['KeyN', 'KeyW', 'KeyL', 'KeyT', 'KeyO', 'ArrowLeft', 'ArrowRight'].includes(e.code)) ||
      ((e.metaKey || e.ctrlKey) &&
        ['KeyL', 'KeyF', 'KeyP', 'KeyR', 'KeyO', 'KeyW', 'KeyT', 'KeyN', 'Tab'].includes(e.code))
    ) {
      e.preventDefault()
      if (e.isTrusted) post({ kind: 'key', code: e.code, shift: e.shiftKey })
    }
  },
  true,
)
