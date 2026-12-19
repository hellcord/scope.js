import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { zipSync } from 'fflate'
import { dropData } from './drop.mjs'

const server = await preview({ preview: { host: '127.0.0.1', port: 4447 } })
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
const page = await browser.newPage({ reducedMotion: 'reduce' })
page.setDefaultTimeout(15000)
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
try {
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => window.scope)
  await page.evaluate(async () => {
    const dir = 'apps/linuxapi.app/'
    scope.fs.write(
      dir + 'manifest.json',
      JSON.stringify({
        id: 'linuxapi',
        title: 'Linux SDK',
        main: 'main.js',
      }),
    )
    scope.fs.write(
      dir + 'main.js',
      `
      import { exec, spawn, pwd, cd, list, kill, which, memory } from 'std:process'
      import { readText, readdir, writeJSON, mkdir } from 'std:fs'
      import {Window,linux,ipcMain} from '@scope/main'
      ipcMain.handle('run', async (_,id) => {
        if(id==='pwd') return pwd()
        if(id==='home') return cd('/home/user')
        if(id==='fs') {
          await mkdir('fs test/sub', {recursive:true})
          await writeJSON('fs test/sub/data.json', {key:'привет'})
          return readdir('fs test/sub')
        }
        if(id==='list') return list()
        if(id==='memory') return memory()
        if(id==='kill') {
          const child=await spawn('sleep',['15'])
          child.kill()
          return child.exited
        }
        if(id==='node') return exec('node',['--','task.mjs','a b','*'],{cwd:'.'})
        if(id==='text') return readText('apps/linuxapi.app/result.txt')
        if(id==='entries') return linux.readDir('apps/linuxapi.app')
        if(id==='cwd') return exec('pwd',[],{cwd:'/apps'})
        if(id==='invalid') return linux.execFile('pwd',[],{cwd:'relative'})
        if(id==='timeout') return linux.execFile('node',['--','task.mjs'],{timeoutMs:30001})
      })
      await new Window().loadFile('view.js')
      await new Window().loadFile('direct.js')`,
    )
    scope.fs.write(
      dir + 'task.mjs',
      `
      import {writeFileSync} from 'node:fs'
      writeFileSync('result.txt',process.argv.slice(2).join('|'))
      console.log(process.cwd())`,
    )
    scope.fs.write(
      dir + 'view.js',
      `
      import {ipcRenderer} from '@scope/renderer'
      window.run=id=>ipcRenderer.invoke('run',id)
      document.body.textContent='Ready'`,
    )
    scope.fs.write(
      dir + 'direct.js',
      `
      import { linux } from 'std:renderer'
      import { exec, spawn, pwd, cd, list, kill, which, memory } from 'std:process'
      import * as fs from 'std:fs'
      window.runFS = async () => {
        const dir = 'fs test/sub/'
        const name = dir + '-a b $HOME *'
        const json = await fs.readJSON(dir + 'data.json')
        await fs.writeFile(name, new Uint8Array([0,255,1]))
        await fs.appendFile(name, new Uint8Array([128]))
        await fs.copyFile(name, dir+'copy')
        await fs.rename(dir+'copy', dir+'moved')
        const bytes = await fs.readFile(dir+'moved')
        const stats = await fs.stat(name)
        const folder = await fs.stat(dir)
        await fs.writeFile(name,'')
        await fs.appendFile(name,'текст')
        const text = await fs.readFile(name,'utf8')
        await fs.rm('fs test',{recursive:true})
        return [json.key,...bytes,stats.size,stats.isFile(),folder.isDirectory(),text,await fs.exists(name)]
      }
      window.start = (script, options, method) => {
        linux[method]('sh', ['-c', script], options).catch(error => document.body.textContent = error.message)
      }
      window.run = async id => {
        if (id === 'direct-readonly') return fs.writeFile('/apps/fs-test','denied')
        if (id === 'direct-cd') {
          await cd('./fs test/sub/../sub')
          return [pwd(), (await exec('pwd').text()).trim(), (await fs.readJSON('data.json')).key]
        }
        if (id === 'direct-missing') return cd('missing')
        if (id === 'direct-file') return cd('data.json')
        if (id === 'direct-sync') return exec('node',['-e', "const old=process.cwd(); try { process.chdir('data.json') } catch(e) { console.log(JSON.stringify([old,e.code,process.cwd()])) }"]).json()
        if (id === 'direct-memory') return memory()
        if (id === 'direct-tools') {
          const child = await spawn('sleep', ['30'])
          const row = (await list()).find(item => item.pid === child.pid)
          if (!row) throw Error('Missing child in list')
          let stale = false
          try { await kill({...row, start: 'invalid'}) } catch { stale = true }
          await kill(row)
          return [stale, (await child.exited).signal, await which('node'), await which('no such executable')]
        }
        if (id === 'direct-parallel') {
          const child = await spawn('node',['--','worker.mjs'],{cwd:'.'})
          let output = ''
          child.stdout.on('data',chunk => output += chunk)
          child.stdin.write('один' + String.fromCharCode(10))
          const [dir, second, shell, text, json, manifest] = await Promise.all([
            linux.readDir('/apps'),
            spawn('sleep',['30']),
            exec('sh', ['-c', 'printf hello | tr a-z A-Z; printf warning >&2; exit 7']),
            linux.text('printf', ['hello']),
            linux.json('echo',['[1,2]']),
            linux.readJSON('apps/linuxapi.app/manifest.json')
          ])
          second.kill()
          const exit = await second.exited
          child.stdin.end('два' + String.fromCharCode(10))
          const original = await child.exited
          return {dir, pid:child.pid,second:second.pid,exit,original,output,shell,text,json,id:manifest.id}
        }
        if (id === 'direct-error') return linux.text('sh', ['-c', 'echo invalid >&2; exit 2'])
        if (id === 'direct-spawn') {
          const child = await spawn('node', ['--','worker.mjs'], {cwd:'.'})
          let stdout='',stderr=''
          child.stderr.on('data', chunk => stderr += chunk)
          child.stdout.on('data', chunk => {
            stdout += chunk
            if (stdout.trim() === 'ПЕРВОЕ') child.stdin.end('второе' + String.fromCharCode(10))
          })
          child.stdin.write('первое' + String.fromCharCode(10))
          const exit=await child.exited
          return {pid:child.pid,stdout,stderr,exit}
        }
        if (id === 'direct') return linux.readDir('/apps')
        if (id === 'direct-invalid') return linux.execFile('pwd', [], {cwd:'relative'})
        if (id === 'direct-node') return linux.execFile('node', ['--','task.mjs','one','two'], {cwd:'.'})
      }
      document.body.textContent = linux && linux === window.scopeApp.linux ? 'Enabled' : 'Missing'
    `,
    )
    scope.fs.write(
      dir + 'worker.mjs',
      `
      import {createInterface} from 'node:readline'
      console.error(process.pid)
      for await (const line of createInterface({input:process.stdin})) console.log(line.toUpperCase())
    `,
    )
    await scope.packages.install(dir)
    await scope.open('linuxapi')
  })
  const body = page.frameLocator('[data-window=linuxapi] iframe').locator('body')
  await body.getByText('Ready').waitFor()
  assert.equal(await body.evaluate(() => typeof scopeApp.linux.execAsync), 'function')
  const direct = page.frameLocator('[data-window="linuxapi:2"] iframe').locator('body')
  await direct.getByText('Enabled').waitFor()
  const run = (id) => (id.startsWith('direct') ? direct : body).evaluate((_, id) => window.run(id), id)
  await assert.rejects(run('direct-invalid'), /cwd/)
  await assert.rejects(run('invalid'), /cwd/)
  await assert.rejects(run('timeout'), /timeoutMs/)
  assert.equal(await page.locator('dialog[open]').count(), 0)
  assert.deepEqual(await run('fs'), ['data.json'])
  const sub = '/home/user/fs test/sub'
  assert.deepEqual(await run('direct-cd'), [sub, sub, 'привет'])
  assert.equal(await run('pwd'), sub)
  await assert.rejects(run('direct-missing'))
  await assert.rejects(run('direct-file'))
  assert.equal(await run('pwd'), sub)
  assert.deepEqual(await run('direct-sync'), [sub, 'ENOTDIR', sub])
  await run('home')
  assert.deepEqual(await direct.evaluate(() => window.runFS()), [
    'привет',
    0,
    255,
    1,
    128,
    4,
    true,
    true,
    'текст',
    false,
  ])
  await assert.rejects(run('direct-readonly'))
  console.log('✓ std:fs · JSON, bytes, stat, append, rename, copy, removal and read-only /apps')
  const response = await direct.evaluate(async () => {
    const { linux } = window.scopeApp
    const cmd = linux.exec('sh', ['-c', 'echo once >> /tmp/scope-exec-count; echo "[1,2]"'])
    const [json, lines, result] = await Promise.all([cmd.json(), cmd.lines(), cmd])
    if ((await linux.exec('echo shell-expansion')).ok) throw Error('Unexpected shell execution')
    if ((await linux.exec('pwd').text()).trim() !== '/home/user') throw Error('Bad default cwd')
    const literal = 'file name * $HOME | test'
    if ((await linux.exec('printf', ['%s', literal]).text()) !== literal)
      throw Error('Arguments changed')
    const count = await linux.execFile('cat', ['/tmp/scope-exec-count']).lines()
    const bad = linux.exec('sh', ['-c', 'printf partial; printf denied >&2; exit 9'])
    const error = await bad
      .json()
      .catch((e) => (linux.isExecError(e) ? [e.kind, e.exitCode, e.stdout, e.stderr] : null))
    return {
      promise: cmd instanceof Promise,
      json,
      lines,
      ok: result.ok,
      text: await result.text(),
      count,
      error,
    }
  })
  assert.deepEqual(response, {
    promise: true,
    json: [1, 2],
    lines: ['[1,2]'],
    ok: true,
    text: '[1,2]\n',
    count: ['once'],
    error: ['exit', 9, 'partial', 'denied'],
  })
  console.log('✓ ExecResponse · one guest execution, multiple readers and typed errors')
  const [stale, signal, binary, missing] = await run('direct-tools')
  assert.equal(stale, true)
  assert.equal(signal, 15)
  assert.match(binary, /\/node$/)
  assert.equal(missing, null)
  console.log('✓ std:process · spawn, list, stale PID, kill and which')
  const [parallel, processes, memory] = await Promise.all([
    run('direct-parallel'),
    run('list'),
    run('memory'),
  ])
  assert.deepEqual(Object.keys(memory).sort(), ['available', 'total', 'used'])
  assert.equal((await run('direct-memory')).total, memory.total)
  assert.ok(processes.some((row) => row.pid === 1))
  assert.ok(memory.total > 0 && memory.used === memory.total - memory.available)
  assert.ok(parallel.dir.includes('editor.app'))
  assert.notEqual(parallel.pid, parallel.second)
  assert.equal(parallel.exit.signal, 15)
  assert.equal(parallel.original.exitCode, 0)
  assert.equal(parallel.output, 'ОДИН\nДВА\n')
  assert.deepEqual(parallel.shell, { stdout: 'HELLO', stderr: 'warning', exitCode: 7, signal: null })
  assert.equal(parallel.text, 'hello')
  assert.deepEqual(parallel.json, [1, 2])
  assert.equal(parallel.id, 'linuxapi')
  await assert.rejects(run('direct-error'), /invalid/)
  assert.equal(await page.locator('dialog[open]').count(), 0)
  console.log('✓ concurrent commands, independent processes, shell, JSON and system info')
  const worker = await run('direct-spawn')
  assert.equal(worker.pid, Number(worker.stderr))
  assert.equal(worker.stdout, 'ПЕРВОЕ\nВТОРОЕ\n')
  assert.deepEqual(worker.exit, { exitCode: 0, signal: null })
  assert.deepEqual(await run('kill'), { exitCode: null, signal: 15 })
  console.log('✓ spawn · live stdin, stdout, stderr, guest PID and SIGTERM')
  const task = await run('node')
  assert.equal(task.exitCode, 0, task.stderr)
  assert.equal(task.stdout.trim(), '/home/user/apps/linuxapi.app')
  assert.equal(await run('text'), 'a b|*')
  assert.ok((await run('entries')).includes('result.txt'))
  assert.equal((await run('cwd')).stdout.trim(), '/apps')
  assert.ok((await run('direct')).includes('editor.app'))
  assert.equal((await run('direct-node')).exitCode, 0)
  await page.evaluate(async () => {
    const dir = 'apps/legacy.app/'
    scope.fs.write(
      dir + 'manifest.json',
      JSON.stringify({ id: 'legacy', title: 'HTML', entry: 'index.html' }),
    )
    scope.fs.write(
      dir + 'index.html',
      '<script type="module">import {linux} from "std:renderer"; document.body.textContent=await linux.text("printf", ["available"])</script>',
    )
    await scope.packages.install(dir)
    await scope.open('legacy')
  })
  await page.frameLocator('[data-window=legacy] iframe').getByText('available').waitFor()
  // Wait for the worker itself to report readiness, then terminate its owner.
  async function startJob(name, detached, method = 'spawn') {
    await direct.getByText('Enabled').waitFor()
    const script = `setsid sh -c 'echo ready >/tmp/${name}; sleep 2; echo child >>/tmp/${name}' & wait; echo parent >>/tmp/${name}`
    await direct.evaluate((_, args) => window.start(...args), [script, { detached }, method])
    await waitForMarker(name, 'ready')
  }
  async function waitForMarker(name, text) {
    for (let i = 0; i < 60; i++) {
      const log = await page.evaluate(
        (name) => scope.disk.readFile('/tmp/' + name, 'utf8').catch(() => ''),
        name,
      )
      if (log.includes(text)) return
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    throw Error('Missing ' + name + ' marker: ' + text)
  }
  await startJob('command', false, 'execFile')
  await page.evaluate(() => scope.kill('linuxapi'))
  await page.locator('[data-app=linuxapi]').waitFor({ state: 'detached' })
  await page.evaluate(() => scope.open('linuxapi'))
  await startJob('owned', false)
  assert.ok(await page.evaluate(() => scope.kill('linuxapi:2')))
  await page.locator('[data-app=linuxapi]').waitFor({ state: 'detached' })
  assert.equal(await page.locator('[data-window=legacy]').count(), 1)
  await page.evaluate(() => scope.open('linuxapi'))
  await startJob('independent', true)
  await page.evaluate(() => scope.close('linuxapi:2'))
  await page.locator('[data-window="linuxapi:2"]').waitFor({ state: 'detached' })
  assert.equal(await page.locator('[data-window=linuxapi]').count(), 1)
  await page.evaluate(() => scope.kill('linuxapi'))
  await waitForMarker('independent', 'parent')
  assert.equal(await page.evaluate(() => scope.disk.readFile('/tmp/command', 'utf8')), 'ready\n')
  assert.equal(await page.evaluate(() => scope.disk.readFile('/tmp/owned', 'utf8')), 'ready\n')
  assert.equal(
    await page.evaluate(() => scope.disk.readFile('/tmp/independent', 'utf8')),
    'ready\nchild\nparent\n',
  )
  console.log('✓ Linux · instance shutdown, child session cleanup and detached execution')
  const dir = 'docs/examples/digest.app/'
  const archive = zipSync(
    Object.fromEntries(
      readdirSync(dir)
        .filter((name) => !name.startsWith('.'))
        .map((name) => [name, readFileSync(dir + name)]),
    ),
  )
  await dropData(page, '#stage', 'digest.app.zip', archive, 'application/zip')
  await page.waitForFunction(() => scope.fs.read('digest.app/main.ts'))
  await page.evaluate(async () => {
    await scope.packages.install('digest.app/')
    await scope.open('digest')
  })
  const digest = page.frameLocator('[data-window=digest] iframe')
  async function hash(text) {
    await digest.getByLabel('Текст').fill(text)
    await digest.locator('body').evaluate(async () => {
      await document.fonts.ready
    })
    await digest.getByRole('button', { name: 'Вычислить SHA-256' }).click()
    await digest.getByText(createHash('sha256').update(text).digest('hex')).waitFor()
    return digest.getByText(/Node.js · PID/).textContent()
  }
  const pid = await hash('Первый текст')
  assert.equal(await hash('Ещё один текст'), pid)
  await digest.getByRole('button', { name: 'Завершить' }).click()
  await digest.getByText('Процесс завершён').waitFor()
  if (process.env.EXAMPLE_DIR) writeFileSync(process.env.EXAMPLE_DIR + '/digest.app.zip', archive)
  console.log('✓ Digest · two requests to the same Node process and graceful exit')
  assert.deepEqual(errors, [])
  console.log('✓ Linux SDK · Node, cwd, arguments, file access, IPC and validation')
} catch (error) {
  console.log(
    await Promise.all(
      page.frames().map((frame) =>
        frame
          .locator('body')
          .innerText({ timeout: 500 })
          .then((text) => text.slice(-180))
          .catch(() => ''),
      ),
    ),
  )
  console.log(errors, await page.locator('dialog,#toast,.packaged').allInnerTexts())
  throw error
} finally {
  await browser.close()
  await server.close()
}
