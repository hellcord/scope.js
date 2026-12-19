import { test } from 'node:test'
import assert from 'node:assert/strict'
import { attachTerminal, bufferInput, nodeCommand } from '../apps/terminal.app/pty.ts'

function screen() {
  const data = new Set(),
    resize = new Set(),
    output = []
  return {
    cols: 80,
    rows: 24,
    output,
    data,
    resize,
    onData(fn) {
      data.add(fn)
      return { dispose: () => data.delete(fn) }
    },
    onResize(fn) {
      resize.add(fn)
      return { dispose: () => resize.delete(fn) }
    },
    write(bytes, done) {
      output.push(bytes)
      done()
    },
    type(value) {
      for (const send of data) send(value)
    },
  }
}
function pty() {
  const input = [],
    sizes = []
  let output, end
  return {
    input,
    sizes,
    closed: false,
    output: new ReadableStream({
      start(controller) {
        output = controller
      },
    }),
    ended: new Promise((resolve) => (end = resolve)),
    async write(data) {
      input.push(data)
    },
    resize(...args) {
      sizes.push(args)
    },
    print(data) {
      output.enqueue(data)
    },
    kill(signal) {
      assert.equal(signal, 'KILL')
      output.close()
      end({ type: 'signal', signal: 9 })
    },
    finish() {
      output.close()
      end({ type: 'exit', code: 0 })
    },
    async close() {
      this.closed = true
    },
  }
}
test('Первые клавиши сохраняются до подключения Bash, окна получают независимые PTY', async () => {
  const shell = screen(),
    other = screen(),
    first = pty(),
    second = pty()
  const controller = new AbortController()
  bufferInput(shell)
  shell.type('ec')
  const a = attachTerminal(shell, first, controller.signal)
  const b = attachTerminal(other, second, new AbortController().signal)
  shell.type('ho')
  other.type('pwd')
  const encoder = new TextEncoder()
  first.print(encoder.encode('one'))
  second.print(encoder.encode('two'))
  for (const resize of shell.resize) resize({ cols: 90, rows: 12 })
  controller.abort()
  second.finish()
  assert.deepEqual(await Promise.all([a, b]), [137, 0])
  assert.deepEqual(first.input, ['ec', 'ho'])
  assert.deepEqual(second.input, ['pwd'])
  assert.deepEqual(shell.output, [encoder.encode('one')])
  assert.deepEqual(other.output, [encoder.encode('two')])
  assert.deepEqual(first.sizes, [
    [80, 24],
    [90, 12],
  ])
  assert.ok(first.closed && second.closed)
  assert.equal(shell.data.size + other.data.size + shell.resize.size + other.resize.size, 0)
})

test('Burst output is bounded and the shell waits for the last xterm callback', async () => {
  const shell = screen()
  const guest = pty()
  const callbacks = []
  shell.write = (bytes, done) => {
    shell.output.push(bytes[0])
    callbacks.push(done)
  }
  const exit = attachTerminal(shell, guest, new AbortController().signal)
  for (const n of [1, 2, 3]) guest.print(new Uint8Array(32768).fill(n))
  guest.finish()
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(shell.output, [1, 2])
  callbacks.shift()()
  callbacks.shift()()
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(shell.output, [1, 2, 3])
  assert.equal(guest.closed, false)
  callbacks.shift()()
  assert.equal(await exit, 0)
  assert.equal(guest.closed, true)
})

test('F5 quotes filenames for Bash', () => {
  assert.equal(nodeCommand('-v'), 'node ./-v')
  assert.equal(nodeCommand("it's $ a!.cjs"), "node './it'\\''s $ a!.cjs'")
  for (const path of ['a\nb', 'x\x1b', 'a\x7f']) assert.throws(() => nodeCommand(path))
})
