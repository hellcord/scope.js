import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ScopeFS } from '../src/filesystem/scope-fs.ts'

const encode = (text) => new TextEncoder().encode(text)
const content = async (handle) => new TextDecoder().decode(await handle.read(0, 100))
function volume() {
  const rows = new Map()
  const save = async (records) => {
    for (const row of records)
      row.type ? rows.set(row.path, structuredClone(row)) : rows.delete(row.path)
  }
  const load = () => new ScopeFS([...rows.values()], save, assert.fail)
  return { fs: load(), load }
}

test('9P · open, rename, unlink and replacement keep separate handles', async () => {
  const { fs, load } = volume()
  fs.mkdir('/src')
  const original = fs.create('/src/a', 0o755)
  original.write(0, encode('old'))
  fs.link('/src/a', '/link')
  fs.rename('/src', '/moved')
  fs.put('/new', 'new')
  fs.rename('/new', '/moved/a')
  original.write(3, encode('!'))
  assert.equal(await content(fs.open('/link', {})), 'old!')
  assert.equal(await content(fs.open('/moved/a', {})), 'new')
  fs.remove('/link', false)
  original.write(0, encode('lost'))
  await original.fsync()
  assert.equal(await content(original), 'lost')
  assert.equal(await content(load().open('/moved/a', {})), 'new')
  assert.throws(() => load().getattr('/link'), { code: 'ENOENT' })
})
test('9P · append, sparse writes and truncate preserve bytes after restart', async () => {
  const { fs, load } = volume()
  fs.put('/bytes', new Blob([new Uint8Array([0, 5, 255])]))
  const h = fs.open('/bytes', {})
  h.write(5, new Uint8Array([3]))
  h.setattr({ size: 4 })
  fs.open('/bytes', { append: true }).write(0, new Uint8Array([9]))
  await h.fsync()
  assert.deepEqual([...(await load().open('/bytes', {}).read(0, 16))], [0, 5, 255, 0, 9])
  fs.open('/bytes', { truncate: true })
  h.write(3, new Uint8Array([99]))
  assert.deepEqual([...(await h.read(0, 8))], [0, 0, 0, 99])
})
test('9P · links, permissions, directories and move validation', async () => {
  const { fs, load } = volume()
  fs.mkdirp('/data/sub')
  fs.put('/data/hello', 'hello')
  fs.link('/data/hello', '/text')
  fs.symlink('/data/sub/message', '../hello')
  fs.setattr('/text', { mode: 0o700 })
  assert.throws(() => fs.rename('/data', '/data/sub/loop'), { code: 'EINVAL' })
  assert.throws(() => fs.remove('/data', true), { code: 'ENOTEMPTY' })
  fs.symlink('/escape', '../../etc/passwd')
  assert.throws(() => fs.resolve('/escape'), { code: 'EXDEV' })
  await fs.flush()
  const restored = load()
  const path = restored.resolve('/data/sub/message')
  assert.equal(restored.getattr(path).mode, 0o700)
  assert.equal(restored.getattr(path).ino, restored.getattr('/text').ino)
  restored.drop('/data', true)
  assert.equal(restored.getattr('/text').nlink, 1)
  assert.equal(await content(restored.open('/text', {})), 'hello')
})
test('9P · large binary writes share a Blob and survive random access', async () => {
  const { fs, load } = volume()
  const file = fs.create('/video')
  const chunk = new Uint8Array(128 * 1024)
  chunk[1] = 248
  for (let i = 0; i < 5; i++) file.write(i * chunk.length, chunk)
  file.write(chunk.length - 1, new Uint8Array([99, 109]))
  await file.fsync()
  const restored = load().open('/video', {})
  assert.equal(restored.getattr().size, 5 * chunk.length)
  assert.deepEqual([...(await restored.read(chunk.length - 1, 3))], [99, 109, 248])
})

test('9P · failed transaction can be retried without losing later writes', async () => {
  const stored = new Map()
  let fails = true
  const fs = new ScopeFS(
    [],
    async (records) => {
      if (fails) throw Error('quota')
      for (const row of records) stored.set(row.path, row)
    },
    () => {},
  )
  fs.put('/draft', 'first')
  await assert.rejects(fs.flush(), /quota/)
  fails = false
  fs.put('/draft', 'final')
  await fs.flush()
  assert.equal(new TextDecoder().decode(stored.get('/draft').data), 'final')
})

test('9P · failed parent save blocks queued child writes until retry', async () => {
  const stored = []
  let fails = true
  const fs = new ScopeFS(
    [],
    async (records) => {
      if (fails) {
        fails = false
        throw Error('quota')
      }
      stored.push(...records)
    },
    () => {},
  )
  fs.put('/src/lib/a', 'first')
  const first = fs.flush()
  fs.put('/src/lib/a', 'second')
  const second = fs.flush()
  await assert.rejects(first, /quota/)
  await assert.rejects(second, /quota/)
  assert.equal(stored.length, 0)
  await fs.flush()
  const restored = new ScopeFS(stored)
  assert.equal(await content(restored.open('/src/lib/a', {})), 'second')
})

test('UI · resolve intermediate symlinks before following ..', () => {
  const { fs } = volume()
  fs.put('/src/data', 'nested')
  fs.put('/data', 'root')
  fs.mkdir('/src/lib')
  fs.symlink('/alias', '/home/user/src/lib')
  fs.symlink('/result', 'alias/../data')
  assert.equal(fs.resolve('/result'), '/src/data')
  fs.symlink('/invalid', 'data/../src')
  assert.throws(() => fs.resolve('/invalid'), { code: 'ENOTDIR' })
  fs.symlink('/loop', './loop')
  assert.throws(() => fs.resolve('/loop'), { code: 'ELOOP' })
})

test('9P · empty writes beyond EOF preserve size for text and blobs', () => {
  const { fs } = volume()
  for (const data of ['abc', new Blob(['abc'])]) {
    fs.put('/file', data)
    const handle = fs.open('/file', {})
    assert.equal(handle.write(10, new Uint8Array()), 0)
    assert.equal(handle.getattr().size, 3)
  }
})
