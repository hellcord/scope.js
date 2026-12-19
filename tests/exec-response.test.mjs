import { test } from 'node:test'
import assert from 'node:assert/strict'
import { linuxClient } from '../src/sdk/linux.ts'

const raw = { stdout: '[1,2]\n', stderr: '', exitCode: 0, signal: null }

test('exec · one native promise serves concurrent readers and repeated await', async () => {
  const requests = []
  const linux = linuxClient(async (request) => {
    requests.push(request)
    return raw
  })
  const response = linux.exec('echo', ['[1,2]'], { cwd: '/apps' })
  assert.ok(response instanceof Promise)
  const [result, text, json, lines, checked] = await Promise.all([
    response,
    response.text(),
    response.json(),
    response.lines(),
    response.check(),
  ])
  assert.equal(result.ok, true)
  assert.equal(text, raw.stdout)
  assert.deepEqual(json, [1, 2])
  assert.deepEqual(lines, ['[1,2]'])
  assert.equal(result, checked)
  assert.equal(await result.text(), text)
  assert.deepEqual(await result.json(), json)
  assert.deepEqual(structuredClone(result), raw)
  assert.deepEqual(requests, [{ file: 'echo', args: ['[1,2]'], options: { cwd: '/apps' } }])
})

test('execFile · literal arguments, empty output, CRLF and blank lines', async () => {
  const linux = linuxClient(async ({ file, args }) => {
    assert.equal(file, 'printf')
    assert.deepEqual(args.slice(1), ['a b', '*'])
    return { ...raw, stdout: args[0] }
  })
  for (const [text, lines] of [
    ['', []],
    ['a\r\n\r\nb\n', ['a', '', 'b']],
    ['\n', ['']],
    [' a ', [' a ']],
  ]) {
    assert.deepEqual(await linux.execFile('printf', [text, 'a b', '*']).lines(), lines)
  }
})

test('exec · failure readers preserve output, exit code and signal', async () => {
  for (const data of [
    { ...raw, stdout: 'bad json', stderr: 'denied\n', exitCode: 7 },
    { ...raw, exitCode: null, signal: 15 },
  ]) {
    const linux = linuxClient(async () => data)
    const response = linux.exec('test')
    const result = await response
    assert.equal(result.ok, false)
    for (const read of [response.text(), response.json(), result.lines(), result.check()]) {
      await assert.rejects(read, (error) => {
        assert.ok(linux.isExecError(error))
        assert.equal(error.kind, 'exit')
        for (const key of Object.keys(data)) assert.equal(error[key], data[key])
        return true
      })
    }
  }
})

test('exec · invalid JSON and transport errors retain their causes', async () => {
  const linux = linuxClient(async () => ({ ...raw, stdout: 'not json' }))
  const response = linux.exec('test')
  await assert.rejects(
    response.json(),
    (e) =>
      linux.isExecError(e) && e.kind === 'json' && e.cause instanceof SyntaxError && e.exitCode === 0,
  )
  assert.equal(await response.text(), 'not json')
  const cause = Error('timeout')
  const failed = linuxClient(async () => {
    throw cause
  }).exec('test')
  await assert.rejects(failed, (e) => e.kind === 'request' && e.cause === cause && e.exitCode === null)
  await assert.rejects(failed.text(), /timeout/)
})

test('exec · never parses the program name or expands arguments', async () => {
  const requests = []
  const linux = linuxClient(async (request) => {
    requests.push(request)
    return raw
  })
  const options = { cwd: '/apps', timeoutMs: 2000 }
  const args = ['%s', 'a b * $HOME | cat']
  assert.deepEqual(await linux.exec('printf', args).json(), [1, 2])
  assert.equal(await linux.exec('pwd', [], options).text(), raw.stdout)
  await linux.exec('ls -la')
  await linux.exec('pwd')
  assert.equal(linux.execAsync, linux.exec)
  assert.equal(linux.execFile, linux.exec)
  await linux.execFile('pwd')
  assert.deepEqual(requests, [
    { file: 'printf', args, options: undefined },
    { file: 'pwd', args: [], options },
    { file: 'ls -la', args: [], options: undefined },
    { file: 'pwd', args: [], options: undefined },
    { file: 'pwd', args: [], options: undefined },
  ])
})

test('process · numeric PID resolves the current snapshot and validates signals', async () => {
  const calls = []
  const processes = [
    { pid: 8, user: false, start: '11' },
    { pid: 42, user: true, start: '123' },
  ]
  const { kill, which, list } = linuxClient(
    async (request) => {
      calls.push(request)
      return raw
    },
    async () => processes,
  )
  assert.deepEqual(await list(), processes)
  await assert.rejects(kill(-1), /PID/)
  await assert.rejects(kill(8), /Системный/)
  await assert.rejects(kill(99), /недоступен/)
  await assert.rejects(kill(42, 'BAD'), /сигнал/)
  await assert.rejects(which('/bin/sh'), /имя/)
  assert.equal(calls.length, 0)
  await kill(42, 'SIGCONT')
  assert.deepEqual(calls[0].args.slice(-3), ['42', '123', 'CONT'])
})
