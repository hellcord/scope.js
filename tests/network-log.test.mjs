import test from 'node:test'
import assert from 'node:assert/strict'
import { NetworkLog } from '../apps/browser.app/network-log.ts'

test('polling preserves document, recent requests and live reload dependencies', () => {
  const log = new NetworkLog()
  log.add({ path: '/', body: 'index' })
  const script = { path: '/a%20b.js?v=1', body: 'script' }
  log.add(script)
  for (let i = 0; i < 1000; i++) log.add({ path: '/poll?n=' + i, body: String(i) })
  assert.equal(log.entries.length, 512)
  assert.equal(log.entries[0].body, 'index')
  assert.equal(log.entries.at(-1).body, '999')
  assert.equal(script.body, null)
  assert.ok(log.dependsOn('app/', 'app/a b.js'))
  assert.ok(log.dependsOn('app/', 'app/index.html'))
  assert.ok(!log.dependsOn('app/', 'other/index.html'))
  assert.ok(!log.dependsOn('app/', 'app/other.js'))
})

test('response text budget also applies to a single oversized response', () => {
  const log = new NetworkLog()
  log.add({ path: '/big', body: 'x'.repeat(5 * 1024 * 1024) })
  assert.equal(log.entries[0].body, null)
  assert.equal(log.characters, 0)
  log.add({ path: '/small', body: 'abc' })
  assert.equal(log.characters, 3)
})
