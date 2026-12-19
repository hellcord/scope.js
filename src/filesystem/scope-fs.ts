// The same inode objects serve Explorer and the 9P server. An open file holds
// its inode, so unlink/rename never redirects a writer to a replacement file.
const utf8 = new TextEncoder()
const parent = (path: string) => path.slice(0, path.lastIndexOf('/')) || '/'
const name = (path: string) => path.slice(path.lastIndexOf('/') + 1)
function fail(code: string, path: string): never {
  throw Object.assign(Error(code + ' · ' + path), { code })
}
const empty = new Uint8Array()
const maxSize = 1024 * 1024 * 1024

export function documentValue(data: string | Blob | Bytes) {
  if (typeof data === 'string') return data.includes('\0') ? new Blob([data]) : data
  if (data instanceof Blob) return data
  if (!data.includes(0)) {
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data)
    } catch (error) {
      if (!(error instanceof TypeError)) throw error
    }
  }
  return new Blob([data])
}

type Bytes = Uint8Array<ArrayBuffer>
type NodeType = 'file' | 'dir' | 'symlink'
type Attributes = {
  mode: number
  uid: number
  gid: number
  atimeMs: number
  ctimeMs: number
  mtimeMs: number
  size: number
}
type NodeData = Attributes & {
  ino: number
  type: NodeType
  data: Blob | Bytes
  target?: string
}
type Inode = NodeData & { paths: Set<string>; children: Set<string> }
export type NodeRecord = NodeData & { path: string }
export type NodeChange = NodeRecord | { path: string; type?: never; ino?: never }
export type Rename = { path: string; next: string }
type Save = (records: NodeChange[]) => Promise<void>
type Report = (error: unknown) => void

export class ScopeFS {
  save?: Save
  report?: Report
  entries: Map<string, Inode>
  dirty: Set<string>
  pending: Promise<void>
  source: string
  ino: number
  inodes: Map<number, Inode>
  queued = false
  onChange?: (paths: string[], source: string, rename?: Rename) => void
  onHostChange?: (paths: string[]) => void
  constructor(records: NodeRecord[], save?: Save, report?: Report) {
    this.save = save
    this.report = report
    this.entries = new Map()
    this.dirty = new Set()
    this.pending = Promise.resolve()
    this.source = 'linux'
    this.ino = Math.floor(Math.random() * 2 ** 51) + 2
    const inodes = (this.inodes = new Map<number, Inode>())
    this.entries.set('/', { ...this.node('dir', 0o755), ino: 1, paths: new Set(['/']) })
    for (const { path, ...record } of records) {
      const node = inodes.get(record.ino) || {
        ...record,
        paths: new Set<string>(),
        children: new Set<string>(),
      }
      node.paths.add(path)
      inodes.set(node.ino, node)
      this.entries.set(path, node)
    }
    for (const path of this.entries.keys())
      if (path !== '/') this.lookup(parent(path)).children.add(path)
  }
  // Another page committed these paths. Keep handles on unchanged inodes live.
  receive(records: NodeChange[], source = 'tab') {
    const changes = [],
      discarded = []
    for (const { path, ...record } of records) {
      const old = this.entries.get(path)
      if (this.dirty.has(path)) continue
      if (old && old.ino !== record.ino) {
        old.paths.delete(path)
        discarded.push(old)
        this.entries.delete(path)
        this.entries.get(parent(path))?.children.delete(path)
      }
      if (record.type) {
        const node = Object.assign(
          this.inodes.get(record.ino) ?? { paths: new Set<string>(), children: new Set<string>() },
          record,
        )
        node.paths.add(path)
        this.entries.set(path, node)
        this.inodes.set(node.ino, node)
      }
      changes.push(path)
    }
    for (const path of changes)
      if (this.entries.has(path)) this.entries.get(parent(path))?.children.add(path)
    for (const old of discarded) if (!old.paths.size) this.inodes.delete(old.ino)
    this.onChange?.(changes, source)
    this.onHostChange?.(changes)
  }
  node(type: NodeType, mode: number, data: Blob | Bytes = empty): Inode {
    const time = Date.now()
    return {
      ino: this.ino++,
      type,
      mode,
      uid: 1000,
      gid: 1000,
      mtimeMs: time,
      ctimeMs: time,
      atimeMs: time,
      size: data instanceof Blob ? data.size : data.length,
      data,
      paths: new Set(),
      children: new Set(),
    }
  }
  lookup(path: string, type?: NodeType) {
    const node = this.entries.get(path)
    if (!node) fail('ENOENT', path)
    if (type && type !== node.type)
      fail(type === 'dir' ? 'ENOTDIR' : node.type === 'dir' ? 'EISDIR' : 'EINVAL', path)
    return node
  }
  // 9P resolves links itself. UI reads resolve links only inside this mount.
  resolve(path: string, depth = 0): string {
    if (depth > 40) fail('ELOOP', path)
    let key = ''
    const parts = path.split('/').filter(Boolean)
    for (const [i, part] of parts.entries()) {
      if (part === '.') continue
      if (part === '..') {
        if (!key) fail('EXDEV', path)
        key = parent(key)
        if (key === '/') key = ''
        continue
      }
      key += '/' + part
      const node = this.lookup(key)
      if (node.type !== 'symlink') {
        if (node.type !== 'dir' && i < parts.length - 1) fail('ENOTDIR', key)
        continue
      }
      const target = this.readlink(key)
      if (target.startsWith('/') && target !== '/home/user' && !target.startsWith('/home/user/'))
        fail('EXDEV', key)
      const dir = target.startsWith('/') ? target.slice('/home/user'.length) : parent(key) + '/' + target
      // A component before ".." may itself point to a different directory.
      return this.resolve([dir, ...parts.slice(i + 1)].join('/'), depth + 1)
    }
    return key || '/'
  }
  record(path: string): NodeChange {
    const node = this.entries.get(path)
    if (!node) return { path }
    const { data, type, ino, mode, uid, gid, size, mtimeMs, ctimeMs, atimeMs, target } = node
    return {
      path,
      type,
      ino,
      mode,
      uid,
      gid,
      size,
      mtimeMs,
      ctimeMs,
      atimeMs,
      target,
      data: data instanceof Blob ? data : data.slice(0, size),
    }
  }
  mark(path: string) {
    if (path === '/') return
    this.dirty.add(path)
    if (!this.save || this.queued) return
    this.queued = true
    // At most one background snapshot waits behind an IndexedDB transaction.
    // Consecutive 9P writes can then share a snapshot, even for large files.
    const drain = () => {
      this.queued = false
      this.flush().catch(this.report)
    }
    this.pending.then(drain, drain)
  }
  flush() {
    if (!this.dirty.size || !this.save) return this.pending
    const paths = [...this.dirty]
    this.dirty.clear()
    const batch = paths.map((path) => this.record(path))
    // A queued snapshot can depend on parent directories in an earlier batch.
    // On failure, return the whole remaining chain to dirty before retrying.
    const pending = this.pending
      .then(() => this.save?.(batch))
      .catch((error) => {
        for (const path of paths) this.dirty.add(path)
        if (this.pending === pending) this.pending = Promise.resolve()
        throw error
      })
    this.pending = pending
    return pending
  }
  event(paths: string[], rename?: Rename) {
    if (!paths.length) return
    for (const path of paths) this.mark(path)
    if (this.source !== 'linux') this.onHostChange?.(paths)
    this.onChange?.(paths, this.source, rename)
  }
  as<T>(source: string, fn: () => T): T {
    const old = this.source
    this.source = source
    try {
      return fn()
    } finally {
      this.source = old
    }
  }
  attr(node: Inode) {
    const { type, ino, mode, uid, gid, size, mtimeMs, ctimeMs, atimeMs } = node
    return {
      type,
      ino,
      mode,
      uid,
      gid,
      size,
      mtimeMs,
      ctimeMs,
      atimeMs,
      nlink: type === 'dir' ? 2 : node.paths.size,
      version: 0,
    }
  }
  getattr(path: string) {
    return this.attr(this.lookup(path))
  }
  async statfs() {
    const { quota, usage } = (await globalThis.navigator?.storage?.estimate?.()) ?? {}
    if (quota == null || usage == null) return {}
    return {
      bsize: 4096,
      blocks: Math.floor(quota / 4096),
      bfree: Math.max(0, Math.floor((quota - usage) / 4096)),
    }
  }
  close() {
    return this.flush()
  }
  readdir(path: string) {
    return [...this.lookup(path, 'dir').children].map((key) => {
      const { type, ino } = this.lookup(key)
      return { name: name(key), type, ino }
    })
  }
  check(path: string) {
    if (this.entries.has(path)) fail('EEXIST', path)
    if (
      !path.startsWith('/') ||
      path
        .split('/')
        .slice(1)
        .some((part) => !part || part === '..' || part === '.' || part.includes('\0'))
    )
      fail('EINVAL', path)
    if (utf8.encode(name(path)).length > 255) fail('ENAMETOOLONG', path)
    this.lookup(parent(path), 'dir')
  }
  attach(path: string, node: Inode) {
    node.paths.add(path)
    this.entries.set(path, node)
    this.inodes.set(node.ino, node)
    const dir = this.lookup(parent(path), 'dir')
    dir.children.add(path)
    dir.ctimeMs = dir.mtimeMs = Date.now()
    this.mark(parent(path))
  }
  insert(path: string, node: Inode) {
    this.check(path)
    this.attach(path, node)
    this.event([path])
    return node
  }
  mkdir(path: string, mode = 0o755) {
    this.insert(path, this.node('dir', mode))
  }
  mkdirp(path: string) {
    if (path === '/') return
    if (this.entries.has(path)) return this.lookup(path, 'dir')
    this.mkdirp(parent(path))
    this.mkdir(path)
  }
  create(path: string, mode = 0o644) {
    return this.handle(this.insert(path, this.node('file', mode)))
  }
  symlink(path: string, target: string) {
    this.insert(path, { ...this.node('symlink', 0o777), target, size: utf8.encode(target).length })
  }
  readlink(path: string) {
    const target = this.lookup(path, 'symlink').target
    if (target === undefined) fail('EINVAL', path)
    return target
  }
  link(target: string, path: string) {
    this.insert(path, this.lookup(target, 'file'))
  }
  detach(path: string, node: Inode) {
    node.paths.delete(path)
    if (!node.paths.size) this.inodes.delete(node.ino)
    this.entries.delete(path)
    const dir = this.lookup(parent(path), 'dir')
    dir.children.delete(path)
    dir.ctimeMs = dir.mtimeMs = Date.now()
    this.mark(parent(path))
  }
  remove(path: string, dir: boolean) {
    if (path === '/') fail('EBUSY', path)
    const node = this.lookup(path)
    if (dir !== (node.type === 'dir')) fail(dir ? 'ENOTDIR' : 'EISDIR', path)
    if (node.children.size) fail('ENOTEMPTY', path)
    this.detach(path, node)
    this.event([path])
  }
  tree(path: string) {
    const paths = [path]
    for (const key of paths) for (const child of this.lookup(key).children) paths.push(child)
    return paths
  }
  drop(path: string, recursive: boolean) {
    if (!recursive) return this.remove(path, this.lookup(path).type === 'dir')
    if (path === '/') fail('EBUSY', path)
    const paths = this.tree(path).reverse()
    for (const key of paths) this.detach(key, this.lookup(key))
    this.event(paths)
  }
  rename(from: string, to: string) {
    if (from === '/' || to === '/') fail('EBUSY', from)
    const node = this.lookup(from)
    const dest = this.entries.get(to)
    if (dest === node) return
    if (to.startsWith(from + '/')) fail('EINVAL', to)
    if (!dest) this.check(to)
    else {
      if ((node.type === 'dir') !== (dest.type === 'dir'))
        fail(node.type === 'dir' ? 'ENOTDIR' : 'EISDIR', to)
      if (dest.children.size) fail('ENOTEMPTY', to)
      this.detach(to, dest)
    }
    const paths = this.tree(from)
    const nodes = paths.map((key) => this.lookup(key))
    for (let i = paths.length - 1; i >= 0; i--) this.detach(paths[i], nodes[i])
    const next = paths.map((key) => to + key.slice(from.length))
    next.forEach((key, i) => this.attach(key, nodes[i]))
    this.event([...paths, ...next], { path: from.slice(1), next: to.slice(1) })
  }
  copy(from: string, to: string) {
    this.check(to)
    if (to.startsWith(from + '/')) fail('EINVAL', to)
    for (const path of this.tree(from)) {
      const node = this.lookup(path)
      const fresh = this.node(
        node.type,
        node.mode,
        node.data instanceof Blob ? node.data : node.data.slice(0, node.size),
      )
      if (node.type === 'symlink') {
        fresh.target = node.target
        fresh.size = node.size
      }
      this.insert(to + path.slice(from.length), fresh)
    }
  }
  put(path: string, value: string | Blob | ArrayBuffer | Uint8Array, exclusive = false): Inode | void {
    this.mkdirp(parent(path))
    const data =
      typeof value === 'string'
        ? utf8.encode(value)
        : value instanceof Blob
          ? value
          : new Uint8Array(value)
    const node = this.entries.get(path)
    if (!node) return this.insert(path, this.node('file', 0o644, data))
    if (exclusive) fail('EEXIST', path)
    if (node.type === 'symlink') return this.put(this.resolve(path), data)
    if (node.type !== 'file') fail('EISDIR', path)
    node.data = data
    node.size = data instanceof Blob ? data.size : data.length
    this.changed(node)
  }
  changed(node: Inode) {
    node.ctimeMs = node.mtimeMs = Date.now()
    // Keep large binary payloads immutable, so the index and IndexedDB can
    // reference the same Blob without recopying all earlier chunks.
    if (node.size >= 256 * 1024 && !(node.data instanceof Blob)) {
      const bytes = node.data.subarray(0, node.size)
      if (bytes.includes(0)) node.data = new Blob([bytes])
    }
    this.event([...node.paths])
  }
  resize(node: Inode, size: number) {
    if (!Number.isSafeInteger(size) || size < 0 || size > maxSize) fail('EFBIG', 'file')
    if (!size) node.data = empty
    else if (node.data instanceof Blob) {
      node.data =
        size <= node.size
          ? node.data.slice(0, size)
          : new Blob([node.data, new Uint8Array(size - node.size)])
    } else if (size > node.data.length) {
      const buffer = new Uint8Array(Math.min(maxSize, Math.max(size, 2 * node.data.length)))
      buffer.set(node.data.subarray(0, node.size))
      node.data = buffer
    } else if (size > node.size) node.data.fill(0, node.size, size)
    node.size = size
  }
  update(node: Inode, attr: Partial<Attributes>) {
    if (attr.size != null) {
      if (node.type !== 'file') fail('EINVAL', 'size')
      this.resize(node, attr.size)
      node.mtimeMs = Date.now()
    }
    for (const field of ['mode', 'uid', 'gid', 'atimeMs', 'mtimeMs'] as const)
      if (attr[field] != null) node[field] = attr[field]
    node.ctimeMs = Date.now()
    if (attr.size != null || attr.mode != null) this.event([...node.paths])
    else for (const path of node.paths) this.mark(path)
  }
  setattr(path: string, attr: Partial<Attributes>) {
    this.update(this.lookup(path), attr)
  }
  open(path: string, flags: { append?: boolean; truncate?: boolean }) {
    const node = this.lookup(path, 'file')
    if (flags.truncate) this.update(node, { size: 0 })
    return this.handle(node, flags.append)
  }
  handle(node: Inode, append = false) {
    return {
      getattr: () => this.attr(node),
      setattr: (attr: Partial<Attributes>) => this.update(node, attr),
      read: async (offset: number, length: number) =>
        node.data instanceof Blob
          ? new Uint8Array(await node.data.slice(offset, offset + length).arrayBuffer())
          : node.data.slice(offset, Math.min(node.size, offset + length)),
      write: (offset: number, bytes: Bytes) => {
        if (!bytes.length) return 0
        if (append) offset = node.size
        const end = offset + bytes.length
        if (node.data instanceof Blob) {
          if (end > maxSize) fail('EFBIG', 'file')
          node.data = new Blob([
            node.data.slice(0, offset),
            new Uint8Array(Math.max(0, offset - node.size)),
            bytes,
            node.data.slice(end),
          ])
          node.size = node.data.size
        } else {
          if (end > node.size) this.resize(node, end)
          node.data.set(bytes, offset)
        }
        this.changed(node)
        return bytes.length
      },
      fsync: () => this.flush(),
    }
  }
}
