import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

// Only the repository's system packages participate. User volumes are never scanned.
export function providers(root) {
  const result = new Map()
  for (const dir of readdirSync(root).filter((name) => name.endsWith('.app'))) {
    const manifest = resolve(root, dir, 'manifest.json')
    const { id, api, expose = [], modal = false } = JSON.parse(readFileSync(manifest, 'utf8'))
    if (api === undefined) continue
    const file = resolve(root, dir, 'api.ts')
    if (dir !== id + '.app' || !/^[a-z][a-z0-9_]*$/.test(id) || api !== 'api.ts' || !existsSync(file))
      throw Error('Проверьте id и api в ' + manifest)
    if (
      !Array.isArray(expose) ||
      new Set(expose).size !== expose.length ||
      expose.some(
        (name) =>
          typeof name !== 'string' ||
          !/^[a-zA-Z_$][\w$]*$/.test(name) ||
          ['then', 'constructor', 'prototype', '__proto__', 'connect'].includes(name),
      ) ||
      typeof modal !== 'boolean'
    )
      throw Error('Проверьте expose и modal в ' + manifest)
    result.set('app:' + id, { file, manifest, expose, modal })
  }
  return result
}

export default function appAPI() {
  const registry = 'virtual:scope-app-api'
  let apps
  return {
    name: 'scope-app-api',
    enforce: 'pre',
    buildStart() {
      apps = providers(resolve('apps'))
      for (const { manifest } of apps.values()) this.addWatchFile(manifest)
    },
    resolveId(id) {
      if (id === registry) return '\0' + id
      if (!id.startsWith('app:')) return
      if (!apps.has(id)) throw Error('Программа не публикует API · ' + id)
      return apps.get(id).file
    },
    load(id) {
      if (id !== '\0' + registry) return
      const entries = []
      for (const [name, { expose, modal }] of apps) {
        if (!expose.length) continue
        const key = JSON.stringify(name)
        entries.push(
          '[' +
            key +
            ',{expose:' +
            JSON.stringify(expose) +
            ', modal:' +
            modal +
            ',load:()=>import(' +
            key +
            ')}]',
        )
      }
      return 'export default new Map([' + entries.join(',') + '])'
    },
  }
}
