import test from 'node:test'
import assert from 'node:assert/strict'
import { CommandRegistry } from '../src/linux/commands.ts'

function machine() {
  const commands = new Map()
  return {
    commands,
    exec: async () => ({ exitCode: 1 }),
    addCommand: (name, handler) => commands.set(name, handler),
    removeCommand: (name) => commands.delete(name),
  }
}

const save = async () => {}
test('commands · reconnect waits for publication and rollback restores previous handlers', async () => {
  const registry = new CommandRegistry(assert.fail)
  const first = machine(),
    second = machine()
  await registry.connect(first)
  const initial = new Map([
    ['code', () => 1],
    ['edit', () => 2],
  ])
  await registry.replace('editor', initial, save)
  const replacement = new Map([
    ['code', () => 3],
    ['other', () => 4],
  ])
  await assert.rejects(
    registry.replace('editor', replacement, async () => {
      throw Error('Storage unavailable')
    }),
    /Storage/,
  )
  assert.deepEqual(first.commands, initial)
  await Promise.all([registry.replace('editor', replacement, save), registry.connect(second)])
  assert.deepEqual(second.commands, replacement)
  await assert.rejects(registry.replace('another', initial, save), /занята/)
  assert.deepEqual(second.commands, replacement)
})

test('commands · reconnect conflict never replaces or removes an existing Linux command', async () => {
  const messages = []
  const registry = new CommandRegistry((text) => messages.push(text))
  const vm = machine()
  const builtin = () => 1
  vm.commands.set('code', builtin)
  const requested = new Map([['code', () => 2]])
  await registry.replace('editor', requested, save)
  await registry.connect(vm)
  assert.equal(messages.length, 1)
  await assert.rejects(registry.replace('editor', requested, save), /существует/)
  await registry.replace('editor', new Map(), save)
  assert.equal(vm.commands.get('code'), builtin)
})
