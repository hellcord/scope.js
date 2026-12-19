import { moduleGraph } from 'std:modules'
import { resource } from 'std:resources'
import { esc } from 'std:dom'

import type { Resource, ResourceRequest } from 'std:resources'
import type { NetworkEntry } from './network-log.ts'
export type Server = { origin: string; root: string } | null
type Log = (item: NetworkEntry) => void
type RequestOptions = Pick<ResourceRequest, 'method' | 'headers' | 'payload'>
export function projectURL(url: URL, server: Server) {
  return (
    url.origin === 'http://fs.localhost' ||
    (url.protocol === 'http:' && url.hostname === 'localhost' && !!url.port) ||
    url.origin === server?.origin
  )
}
const base64 = (bytes: Uint8Array) => {
  let s = ''
  for (let i = 0; i < bytes.length; i += 16384) s += String.fromCharCode(...bytes.subarray(i, i + 16384))
  return btoa(s)
}
const bytes = (r: Resource) =>
  r.body instanceof Uint8Array
    ? r.body
    : r.base64
      ? Uint8Array.from(atob(r.body ?? ''), (c) => c.charCodeAt(0))
      : new TextEncoder().encode(r.body ?? '')
const text = (r: Resource) => new TextDecoder().decode(bytes(r))
const data = (type: string, body: string) =>
  'data:' + type + ';base64,' + base64(new TextEncoder().encode(body))

export async function request(url: URL, server: Server, log: Log, options: RequestOptions = {}) {
  if (!projectURL(url, server)) throw Error('Источник недоступен')
  const method = options.method || 'GET'
  const isStatic = url.origin === server?.origin
  const path = decodeURIComponent(url.pathname.slice(1))
  const started = performance.now()
  const result: {
    status: number
    headers?: Record<string, string>
    type?: string
    base64?: boolean
    body?: string | Uint8Array
  } = await resource(
    url.hostname === 'localhost' && !isStatic
      ? {
          port: +url.port,
          method,
          path: url.pathname + url.search,
          headers: options.headers || {},
          payload: options.payload,
        }
      : {
          path: (isStatic ? server.root : '') + path,
          method,
          run: url.searchParams.has('__run'),
          static: isStatic,
        },
  )
  result.type ??= result.headers?.['content-type'] || 'text/plain'
  log({
    method,
    started,
    finished: performance.now(),
    headers: result.headers,
    requestHeaders: options.headers,
    size:
      result.body instanceof Uint8Array
        ? result.body.length
        : result.base64 && result.body
          ? (result.body.length * 3) / 4 -
            (result.body.endsWith('==') ? 2 : result.body.endsWith('=') ? 1 : 0)
          : new TextEncoder().encode(result.body || '').length,
    status: result.status,
    path: url.pathname + url.search,
    type: result.type,
    body: /^(text\/)|javascript|json/.test(result.type)
      ? result.body instanceof Uint8Array || result.base64
        ? text(result)
        : result.body
      : null,
  })
  return { ...result, type: result.type }
}
export async function response(url: URL, server: Server, log: Log, options?: RequestOptions) {
  const r = await request(url, server, log, options)
  const body = bytes(r)
  const headers: Record<string, string> = { ...r.headers, 'content-type': r.type ?? 'text/plain' }
  return {
    body: body.buffer instanceof ArrayBuffer ? (body as Uint8Array<ArrayBuffer>) : body.slice(),
    status: r.status,
    headers,
  }
}

// Materialize local URLs in a sandboxed document. No page script shares the desktop origin.
let guestRuntime: Promise<string> | undefined
export async function documentFor(url: URL, server: Server, log: Log, signal: AbortSignal) {
  guestRuntime ??= import('virtual:scope-agent').then(({ default: source }) =>
    data('text/javascript', source),
  )
  const cache = new Map<string, ReturnType<typeof request>>()
  const load = (target: URL) => {
    signal.throwIfAborted()
    if (!cache.has(target.href)) cache.set(target.href, request(target, server, log))
    return cache.get(target.href)!
  }
  const page = await load(url)
  if (page.headers?.location && page.status >= 300 && page.status < 400)
    return { redirect: new URL(page.headers.location, url).href }
  let html
  const kind = /^(image|audio|video)\/[a-z0-9.+-]+/i.exec(page.type)?.[1]?.toLowerCase()
  if (kind) {
    const tag = kind === 'image' ? 'img' : kind
    const src = 'data:' + page.type + ';base64,' + base64(bytes(page))
    html = `<${tag} style="max-width:100%;max-height:96vh" controls src="${esc(src)}"></${tag}>`
  } else if (/^text\/html/i.test(page.type)) html = text(page)
  else html = '<pre style="white-space:pre-wrap">' + esc(text(page)) + '</pre>'
  const doc = document.implementation.createHTMLDocument('')
  doc.documentElement.innerHTML = html
  const base = new URL(doc.querySelector('base[href]')?.getAttribute('href') || url.href, url)
  const asset = async (name: string, from: URL) => {
    if (!name || name.startsWith('#') || /^(data:|blob:)/.test(name)) return name
    const target = new URL(name, from)
    if (target.origin !== url.origin) return target.href
    const item = await load(target)
    return 'data:' + item.type + ';base64,' + base64(bytes(item))
  }
  async function css(source: string, from: URL) {
    const links = Array.from(source.matchAll(/url\(\s*['"]?([^'")]+?)['"]?\s*\)/gi))
    const urls = await Promise.all(links.map((m) => asset(m[1], from)))
    let i = 0
    return source.replace(/url\(\s*['"]?([^'")]+?)['"]?\s*\)/gi, () => 'url("' + urls[i++] + '")')
  }
  const { imports, compile: moduleCode } = moduleGraph(url.origin, async (target) =>
    text(await load(target)),
  )
  for (const node of doc.querySelectorAll<HTMLElement>(
    'script,style,link[rel=stylesheet],img[src],source[src],audio[src],video[src]',
  )) {
    const attr = node.tagName === 'LINK' ? 'href' : 'src'
    const name = node.getAttribute(attr)
    if (node.tagName === 'STYLE') {
      node.textContent = await css(node.textContent, base)
      continue
    }
    if (node.tagName === 'SCRIPT' && !name) {
      if (node.getAttribute('type') === 'module')
        node.textContent = await moduleCode(node.textContent, base)
      continue
    }
    if (!name) continue
    const target = new URL(name, base)
    if (target.origin !== url.origin) {
      node.setAttribute(attr, target.href)
      continue
    }
    node.dataset.scopeUrl = name
    if (node.tagName === 'LINK') {
      ;(node as HTMLLinkElement).href = data('text/css', await css(text(await load(target)), target))
    } else if (node.tagName === 'SCRIPT') {
      const item = await load(target)
      let code = text(item)
      if (item.status >= 400) code = 'console.error(' + JSON.stringify('Не найден ' + name) + ')'
      else if (node.getAttribute('type') === 'module') code = await moduleCode(code, target)
      ;(node as HTMLScriptElement).src = data('text/javascript', code + '\n//# sourceURL=' + target.href)
    } else node.setAttribute(attr, await asset(name, base))
  }
  const script = doc.createElement('script')
  script.dataset.scopeInternal = ''
  script.dataset.base = base.href
  script.src = await guestRuntime
  const map = doc.createElement('script')
  map.type = 'importmap'
  map.dataset.scopeInternal = ''
  map.textContent = JSON.stringify({ imports })
  doc.head.prepend(script, map)
  for (const internal of doc.querySelectorAll('[data-scope-internal]'))
    internal.classList.add('__chobitsu-hide__')
  return { html: '<!doctype html>' + doc.documentElement.outerHTML }
}
