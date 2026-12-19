import { mediaType, imageType } from '../filesystem/file-types.ts'
import cyrillic from '@fontsource/press-start-2p/files/press-start-2p-cyrillic-400-normal.woff2?inline'
import latin from '@fontsource/press-start-2p/files/press-start-2p-latin-400-normal.woff2?inline'
import { coin, landscape } from '../content/art.ts'
import { files, assets, valid } from '../filesystem/workspace.ts'
import { linuxRequest } from '../linux/linux.ts'

const sky = landscape().split(',')[1]
const fonts = `@font-face{font-family:Pixel;src:url(${latin})}@font-face{font-family:Pixel;src:url(${cyrillic});unicode-range:U+0400-04FF}`
const mime: Record<string, string> = {
  html: 'text/html',
  htm: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
  json: 'application/json',
  woff: 'font/woff',
  woff2: 'font/woff2',
  wasm: 'application/wasm',
}

export type Resource = {
  status: number
  type?: string
  headers?: Record<string, string>
  body?: string | Uint8Array
  base64?: boolean
}
export type ResourceRequest = {
  path: string
  method?: string
  run?: boolean
  static?: boolean
  port?: number
  headers?: Record<string, string>
  payload?: ArrayBuffer | null
}
export async function resource(request: ResourceRequest): Promise<Resource> {
  if (request.port) {
    const { port, path, method, payload, headers } = request
    return linuxRequest({ port, path, method, payload, headers })
  }
  let path = request.path
  if (!path || path.endsWith('/') || [...files.keys()].some((k) => k.startsWith(path + '/')))
    path = (path ? path.replace(/\/$/, '') + '/' : '') + 'index.html'
  if (!valid(path)) return { status: 400 }
  const ext = path.split('.').pop()!.toLowerCase()
  const contentType = mediaType(path) || imageType(path) || mime[ext]
  const type =
    (contentType || 'text/plain') +
    (!contentType || contentType.startsWith('text') || ext === 'json' ? '; charset=utf-8' : '')
  if (request.run && ['js', 'mjs', 'cjs'].includes(ext)) {
    const src = '/' + path.split('/').map(encodeURIComponent).join('/')
    return {
      status: 200,
      type: 'text/html',
      body: `<!doctype html><meta charset="utf-8"><title>JavaScript</title><body style="color:#aaa;background:#171822;font:14px system-ui">Вывод программы в консоли<script ${ext === 'mjs' ? 'type="module"' : ''} src="${src}"></script>`,
    }
  }
  const asset = assets.get(path)
  if (asset)
    return {
      status: 200,
      type: contentType || 'application/octet-stream',
      body: new Uint8Array(await asset.arrayBuffer()),
    }
  let body = files.get(path)
  if (body === undefined) {
    if (path === 'sky.png') return { status: 200, type, base64: true, body: sky }
    if (path === 'coin.svg') return { status: 200, type, body: coin }
    if (path === 'favicon.ico') return { status: 204 }
    return { status: 404, type: 'text/plain; charset=utf-8', body: '404 · Файл не найден — ' + path }
  }
  if (path === 'style.css' && body.includes('font-family: Pixel')) body += fonts
  return { status: 200, type, body }
}

export const fileURL = (path: string) =>
  'http://fs.localhost/' + path.split('/').map(encodeURIComponent).join('/')
export function resolveAddress(input: string, current = 'http://fs.localhost/') {
  let value = input.trim()
  const raw = value.replace(/^(?:file|fs):/i, '').replace(/^\/*(?:(?:home\/user|~)(?:\/|$)|\.\/)?/, '')
  let path = raw
  if (!files.has(path))
    try {
      path = decodeURIComponent(raw)
    } catch {}
  if (files.has(path) || assets.has(path) || /^(?:\.\/|\/)[^/]|^(?:file|fs):|^~\//i.test(value))
    return fileURL(path)
  if (/^(localhost|127\.0\.0\.1|fs\.localhost)(?:[/:]|$)/i.test(value)) value = 'http://' + value
  else if (
    !/^https?:/i.test(value) &&
    /^[^\s/:]+\.[^\s/.:]+(:\d+)?(\/|$|\?)/.test(value) &&
    !/^[^/?#]+[.](html?|[cm]?js|css|json|txt|svg|md)([?#]|$)/i.test(value)
  )
    value = 'https://' + value
  const url = new URL(value, current)
  if (url.username || url.password || !['http:', 'https:'].includes(url.protocol))
    throw Error('Проверьте адрес')
  return url.href
}
export function displayAddress(value: string) {
  const label = value.replace(/^http:\/\/fs\.localhost\//, 'fs:///').replace(/\?__run$/, '')
  try {
    return decodeURI(label)
  } catch {
    return label
  }
}
