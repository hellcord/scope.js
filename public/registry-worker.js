// Dev uses this worker on its own. Production includes it in the offline worker.
if (typeof release === 'undefined')
  self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

// Bun follows the exact dist.tarball URL. Route public npm archives back
// through the guest's Fetch adapter without changing integrity or versions.
self.addEventListener('fetch', (event) => {
  const prefix = self.location.origin + '/_linux/bun/'
  const request = event.request
  if (!request.url.startsWith(prefix) || request.method !== 'GET' || request.mode === 'navigate') return
  event.respondWith(
    (async () => {
      const registry = 'https://registry.npmjs.org/'
      const response = await fetch(registry + request.url.slice(prefix.length), {
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      })
      if (!response.ok) return new Response(null, { status: response.status })
      if (!response.headers.get('content-type')?.includes('application/json'))
        return new Response(null, { status: 415 })
      const data = await response.json()
      for (const entry of Object.values(data.versions || {})) {
        const dist = entry?.dist
        if (typeof dist?.tarball === 'string' && dist.tarball.startsWith(registry))
          dist.tarball = 'http://npm.scope/' + dist.tarball.slice(registry.length)
      }
      return Response.json(data)
    })(),
  )
})
