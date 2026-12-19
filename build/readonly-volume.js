import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

// Compile once from a fixed public directory. Requests never become host paths.
// Content-addressed blobs keep arbitrary HTML and JS inert on the shell origin.
function snapshot() {
  const files = new Map()
  const records = []
  function walk(path, prefix) {
    for (const entry of readdirSync(path, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const name = prefix + entry.name
      if (entry.isDirectory()) {
        records.push({ name, directory: true })
        walk(join(path, entry.name), name + '/')
      } else if (entry.isFile()) {
        const data = readFileSync(join(path, entry.name))
        const hash = createHash('sha256').update(data).digest('hex')
        records.push({ name, size: data.length, hash })
        files.set('fs/' + hash + '.bin', data)
      }
    }
  }
  walk(resolve('learning'), '')
  files.set('fs/manifest.json', Buffer.from(JSON.stringify(records)))
  return files
}
function serve(server, dev) {
  let files
  server.middlewares.use((request, response, next) => {
    const path = request.url.split('?')[0].slice(1)
    if (!path.startsWith('fs/')) return next()
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end()
      return
    }
    if (!dev) return next()
    if (!files || path === 'fs/manifest.json') files = snapshot()
    const data = files.get(path)
    if (!data) return response.writeHead(404).end()
    response
      .writeHead(200, {
        'Content-Type': path.endsWith('.json') ? 'application/json' : 'application/octet-stream',
        'Content-Length': data.length,
        'X-Content-Type-Options': 'nosniff',
      })
      .end(request.method === 'HEAD' ? undefined : data)
  })
}
export default function readonlyVolume() {
  return {
    name: 'scope-readonly-volume',
    configureServer(server) {
      serve(server, true)
    },
    configurePreviewServer(server) {
      serve(server, false)
    },
    generateBundle() {
      for (const [fileName, source] of snapshot()) this.emitFile({ type: 'asset', fileName, source })
    },
  }
}
