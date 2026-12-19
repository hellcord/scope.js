// One log per navigation. Keep the document at index zero for Page.getResourceTree.
// Live reload needs dependency names even after the response bodies are evicted.
export interface NetworkEntry {
  path: string
  method: string
  type: string
  status: number
  requestId?: string
  headers?: Record<string, string>
  requestHeaders?: Record<string, string>
  body?: string | null
  started: number
  finished: number
  size: number
}
export class NetworkLog {
  entries: NetworkEntry[] = []
  paths: Set<string> | null = new Set()
  characters = 0

  add(item: NetworkEntry) {
    if (this.paths) {
      try {
        this.paths.add(decodeURIComponent(item.path.slice(1).split('?')[0] || 'index.html'))
        // On very large projects prefer an extra reload to missing an edit.
        if (this.paths.size > 4096) this.paths = null
      } catch {
        // Malformed URL escapes cannot match a workspace path.
      }
    }
    const items = this.entries
    items.push(item)
    this.characters += item.body?.length || 0
    if (items.length > 512) {
      const [old] = items.splice(1, 1)
      this.characters -= old.body?.length || 0
      old.body = null
    }
    // DevTools may still reference script records. Release bodies in place.
    for (let i = 0; this.characters > 4 * 1024 * 1024; i++) {
      this.characters -= items[i].body?.length || 0
      items[i].body = null
    }
  }

  dependsOn(base: string, path: string) {
    return path.startsWith(base) && (!this.paths || this.paths.has(path.slice(base.length)))
  }
}
