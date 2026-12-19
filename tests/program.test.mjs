import test from 'node:test'
import assert from 'node:assert/strict'
import { compileProgram, systemEntries } from '../build/program.js'

test('program · concurrent launches keep independent windows, state and IPC', async () => {
  const code = compileProgram(
    `
    import { Window as AppWindow, ipcMain, type MainSDK } from 'std:main'
    import { exec as run, spawn, list, kill, which, memory, isExecError, type ExecResult } from 'std:process'
    import { readText as read } from 'std:fs'
    import { basename } from 'node:path'
    ipcMain.handle('run', () => run('pwd'))
    ipcMain.handle('fs', () => read('file'))
    let count = 0
    const win = new AppWindow()
    await win.loadFile(basename('view/renderer.ts'))
    ipcMain.handle('next', () => [win.id, ++count])
  `,
    'main.ts',
  )
  const { default: launch } = await import('data:text/javascript,' + encodeURIComponent(code))
  const handlers = new Map()
  function start(id) {
    return launch({
      fs: { readText: (path) => id + path },
      linux: { exec: (file) => id + file },
      Window: class {
        id = id
        async loadFile(file) {
          assert.equal(file, 'renderer.ts')
        }
      },
      ipcMain: { handle: (name, fn) => handlers.set(id + name, fn) },
    })
  }
  await Promise.all([start('a'), start('b')])
  assert.equal(handlers.get('bfs')(), 'bfile')
  assert.equal(handlers.get('arun')(), 'apwd')
  assert.equal(handlers.get('brun')(), 'bpwd')
  assert.deepEqual(handlers.get('anext')(), ['a', 1])
  assert.deepEqual(handlers.get('bnext')(), ['b', 1])
  assert.deepEqual(handlers.get('anext')(), ['a', 2])
})

test('program · only trusted window renderers enter the host bundle', () => {
  const code = systemEntries([
    { id: 'desktop', shell: true },
    { id: 'editor', main: 'main.ts' },
    { id: 'timer', main: 'main.ts', isolated: true },
  ])
  assert.ok(code.includes('/apps/editor.app/renderer.tsx'))
  assert.ok(code.includes('/apps/timer.app/main.ts?program'))
  assert.ok(!code.includes('/apps/timer.app/renderer.tsx'))
  assert.ok(!code.includes('desktop'))
  assert.throws(() => systemEntries([{ id: '../foreign', main: 'main.ts' }]), /точку входа/)
})
