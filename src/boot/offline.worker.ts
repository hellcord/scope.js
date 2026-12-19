// "release" is embedded by Vite. Never cache requests from the VM or project previews.
/// <reference lib="webworker" />
declare const release: { version: string; assets: string[]; pack: string; devtools: string }
const worker = globalThis as unknown as ServiceWorkerGlobalScope
const current = 'scope-shell-' + release.version
worker.addEventListener('install', (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(current)
      await cache.addAll(release.assets.map((path) => new Request(path, { cache: 'reload' })))
      if (!worker.registration.active) await worker.skipWaiting()
    })(),
  ),
)
worker.addEventListener('message', (e) => {
  if (e.data === 'update') e.waitUntil(worker.skipWaiting())
})
worker.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      await worker.clients.claim()
      for (const name of await caches.keys())
        if (name.startsWith('scope-shell-') && name !== current) await caches.delete(name)
    })(),
  ),
)
const types: Record<string, string> = {
  js: 'text/javascript',
  json: 'application/json',
  html: 'text/html',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  png: 'image/png',
  md: 'text/markdown',
}
let archive: Promise<Record<string, string>>
async function inspectorFile(cache: Cache, path: string) {
  archive ??= cache
    .match(release.pack)
    .then(async (response) => {
      if (!response?.body) return {}
      const data = response.body.pipeThrough(new DecompressionStream('gzip'))
      return new Response(data).json()
    })
    .catch(() => ({}))
  const file = (await archive)[path]
  if (file === undefined) return
  const ext = path.split('.').pop() ?? ''
  const body = ['png', 'avif'].includes(ext) ? Uint8Array.from(atob(file), (c) => c.charCodeAt(0)) : file
  return new Response(body, { headers: { 'Content-Type': types[ext] || 'text/plain' } })
}
worker.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  const inspector = url.pathname.startsWith(release.devtools + '/')
  if (
    url.origin !== location.origin ||
    event.request.method !== 'GET' ||
    (!inspector && !release.assets.includes(url.pathname))
  )
    return
  event.respondWith(
    (async () => {
      const cache = await caches.open(current)
      const res =
        (inspector ? await inspectorFile(cache, url.pathname) : await cache.match(url.pathname)) ||
        (await fetch(event.request))
      if (event.request.mode !== 'navigate' && event.request.destination !== 'worker') return res
      const headers = new Headers(res.headers)
      headers.set('Cross-Origin-Opener-Policy', 'same-origin')
      headers.set('Cross-Origin-Embedder-Policy', 'require-corp')
      return new Response(res.body, { headers })
    })(),
  )
})
