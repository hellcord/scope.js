import type { NodeChange } from './scope-fs.ts'
let db: Promise<IDBDatabase>
function connect() {
  db ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('scope.js', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('library')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return db
}
async function request<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => { readonly result: T },
): Promise<T> {
  const conn = await connect()
  return new Promise((resolve, reject) => {
    const tx = conn.transaction('library', mode)
    let op: { readonly result: T }
    try {
      op = fn(tx.objectStore('library'))
    } catch (error) {
      tx.abort()
      reject(error)
      return
    }
    tx.oncomplete = () => resolve(op.result)
    tx.onabort = () => reject(tx.error ?? Error('Запись в IndexedDB прервана'))
  })
}
export const library = {
  saveNodes(records: NodeChange[], marker?: string, metadata: unknown = true) {
    return request('readwrite', (store) => {
      if (marker) store.add(metadata, marker)
      for (const row of records) {
        const key = 'home' + row.path
        if (row.type) store.put(row, key)
        else store.delete(key)
      }
      return store.put(true, 'home-ready')
    })
  },
  nodes(paths: string[]) {
    return request('readonly', (store) => {
      const reads = paths.map((path) => store.get('home' + path))
      return {
        get result() {
          return reads.map((item, index) => item.result ?? { path: paths[index] })
        },
      }
    })
  },
  get: (key: string) => request('readonly', (store) => store.get(key)),
  set: (key: string, value: unknown) => request('readwrite', (store) => store.put(value, key)),
  remove: (key: string) => request('readwrite', (store) => store.delete(key)),
  async list(prefix: string) {
    const upper = prefix.slice(0, -1) + String.fromCharCode(prefix.charCodeAt(prefix.length - 1) + 1)
    const range = IDBKeyRange.bound(prefix, upper, false, true)
    return request('readonly', (store) => store.getAll(range))
  },
}
