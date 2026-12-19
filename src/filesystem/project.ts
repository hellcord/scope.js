export const isJS = (path: string) => /\.[cm]?js$/i.test(path)

// Search the nearest page first. A nested script may be referenced by a parent index.html.
export function runTarget(files: ReadonlyMap<string, string>, path: string, mode = 'auto') {
  if (mode === 'node') return { app: 'node', path }
  if (/\.html?$/i.test(path)) return { app: 'preview', path }
  const page = path.replace(/\.[^./]+$/, '.html')
  if (page !== path && files.has(page)) return { app: 'preview', path: page }
  const parts = path.split('/')
  parts.pop()
  let nearest
  while (true) {
    const dir = parts.length ? parts.join('/') + '/' : ''
    const index = dir + 'index.html'
    if (files.has(index)) {
      nearest ??= index
      const links = files
        .get(index)!
        .matchAll(/\s(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)
      const base = 'http://fs.localhost/' + dir.split('/').map(encodeURIComponent).join('/')
      for (const [, double, single, bare] of links) {
        try {
          const url = new URL(double ?? single ?? bare, base)
          if (url.origin === 'http://fs.localhost' && decodeURIComponent(url.pathname.slice(1)) === path)
            return { app: 'preview', path: index }
        } catch {}
      }
    }
    if (!parts.length) break
    parts.pop()
  }
  if (isJS(path) && mode === 'auto') return { app: 'node', path }
  return { app: 'preview', path: /\.css$/i.test(path) && nearest ? nearest : path }
}

const collator = new Intl.Collator('ru', { numeric: true })
export interface FileTree {
  folders: Map<string, FileTree>
  files: string[]
}
export function fileTree(paths: Iterable<string>, base = '', filter = '') {
  const root: FileTree = { folders: new Map(), files: [] }
  for (const path of [...paths].sort(collator.compare)) {
    if (!path.startsWith(base) || !path.toLowerCase().includes(filter)) continue
    let current = root
    for (const name of path.slice(base.length).split('/').slice(0, -1)) {
      if (!current.folders.has(name)) current.folders.set(name, { folders: new Map(), files: [] })
      current = current.folders.get(name)!
    }
    if (!path.endsWith('/')) current.files.push(path)
  }
  return root
}
