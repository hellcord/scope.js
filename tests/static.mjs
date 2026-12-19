import { answer } from './dialogs.mjs'
import { dropFiles } from './drop.mjs'
import { chromium } from 'playwright-core'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { once } from 'node:events'
import { extname } from 'node:path'
import assert from 'node:assert/strict'

// Intentionally no isolation headers, SPA fallback, API routes or WebSocket server.
let updated = false
const missing = []
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://local').pathname
  const file = path === '/' ? '/index.html' : path
  try {
    let data = await readFile('dist' + file)
    if (updated && file === '/sw.js')
      data = data.toString().replace(/"version":"[^"]+"/, '"version":"updated"')
    if (updated && file === '/index.html')
      data = data.toString().replace('<title>Scope.js</title>', '<title>Scope.js 2</title>')
    const type = {
      '.js': 'text/javascript',
      '.css': 'text/css',
      '.html': 'text/html',
      '.svg': 'image/svg+xml',
      '.woff2': 'font/woff2',
      '.mp3': 'audio/mpeg',
      '.mp4': 'video/mp4',
    }[extname(file)]
    res.writeHead(200, { 'Content-Type': type || 'application/octet-stream' }).end(data)
  } catch {
    if (path !== '/favicon.ico') missing.push(path)
    res.writeHead(404).end()
  }
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const b = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
})
try {
  const context = await b.newContext({ viewport: { width: 1440, height: 900 } })
  const p = await context.newPage()
  const errors = []
  p.on('pageerror', (err) => errors.push(err.message))
  p.setDefaultTimeout(10000)
  await context.route('https://**', (r) => r.abort())
  await p.goto('http://127.0.0.1:' + server.address().port + '/')
  await p.locator('#logo').waitFor()
  await p.waitForFunction(() => crossOriginIsolated && !!navigator.serviceWorker.controller)
  await p.context().setOffline(true)
  await p.locator('#stage').click({ button: 'right', position: { x: 450, y: 200 } })
  await p.getByText('Новая папка', { exact: true }).click()
  await answer(p, 'lesson')
  await p.locator('.shortcut').getByText('lesson').click({ button: 'right' })
  await p.locator('#menu').getByText('Открыть в редакторе').click()
  const editor = p.locator('.editor')
  await editor.locator('.editor-empty').getByText('Новый файл').click({ trial: true })
  await editor.locator('.editor-empty').getByText('Новый файл').click()
  await p.keyboard.insertText('console.log(42)')
  await p.keyboard.press('ControlOrMeta+s')
  assert.equal(
    await p.locator('.file-dialog').getAttribute('data-directory'),
    '/home/user/Desktop/lesson',
  )
  await answer(p, 'main.js')
  await editor.locator('.tabs .selected[data-path="Desktop/lesson/main.js"]').waitFor()
  await p.getByText('Съёмка', { exact: true }).click()
  await p.getByText('Сохранить сцену', { exact: true }).click()
  await answer(p, 'Код')
  assert.deepEqual(await p.evaluate(() => scope.scenes()), ['Код'])
  await p.keyboard.press('F8')
  assert.ok(await p.locator('#bar').isHidden())
  await p.keyboard.press('Escape')
  await p.click('[data-id=browser]')
  assert.equal(await p.locator('.guest iframe').count(), 0)
  assert.equal(await p.locator('.address input').inputValue(), '')
  await p.fill('.address input', 'fs:///index.html')
  await p.press('.address input', 'Enter')
  await p.frameLocator('.guest iframe').locator('#collect').click()
  await p.click('.browser [data-action=devtools]')
  const dev = p.frameLocator('.inspector-frame:visible')
  const panel = (name) => dev.getByText(name, { exact: true }).filter({ visible: true }).first().click()
  await panel('Console')
  await dev.getByText('Игра запущена!').first().waitFor()
  console.log('✓ DevTools доступны при первом открытии без сети')
  await p.evaluate(async () => {
    scope.fs.write('Desktop/lesson/value.js', 'export const value = 40')
    scope.fs.write('Desktop/lesson/data.json', '{"offset":2}')
    scope.fs.write(
      'Desktop/lesson/index.html',
      `<output></output><script type="module">
    import {value} from './value.js'
    const {offset}=await fetch('./data.json').then(r=>r.json())
    document.querySelector('output').textContent=value+offset
    </script>`,
    )
    await scope.open('browser', 'fs:///Desktop/lesson/index.html')
  })
  const guest = p.frameLocator('.guest iframe:visible')
  await guest.getByText('42', { exact: true }).waitFor()
  await p.evaluate(() => scope.fs.write('Desktop/lesson/value.js', 'export const value = 41'))
  await guest.getByText('43', { exact: true }).waitFor()
  await panel('Elements')
  await dev.locator('.webkit-html-text-node').getByText('43', { exact: true }).first().waitFor()
  await panel('Network')
  await dev.locator('tr').filter({ hasText: 'data.json' }).first().waitFor()
  await guest.locator('output').click()
  console.log('✓ ES-модули, fetch из проекта, обновление зависимостей, DOM и журнал запросов')
  await p.keyboard.press('Alt+1')
  await p.locator('.browser').waitFor({ state: 'hidden', timeout: 1500 })
  await p.evaluate(() => scope.close('desktop'))
  await p.locator('#recover').click()
  await p.click('[data-id=music]')
  await dropFiles(p, '.music', ['public/media/0.mp3'])
  await p.locator('.playlist').getByText('0.mp3').waitFor()
  await p.reload({ waitUntil: 'domcontentloaded' })
  await editor.locator('.monaco-editor .view-line').filter({ hasText: '42' }).waitFor()
  await p.locator('.playlist').getByText('0.mp3').waitFor()
  await p.locator('.shortcut').getByText('lesson').waitFor()
  assert.deepEqual(await p.evaluate(() => scope.scenes()), ['Код'])
  await context.setOffline(false)
  const other = await context.newPage()
  other.on('pageerror', (err) => errors.push(err.message))
  other.setDefaultTimeout(10000)
  await other.goto(p.url(), { waitUntil: 'domcontentloaded' })
  await other.locator('#logo').waitFor()
  updated = true
  await other.evaluate(async () => {
    await (await navigator.serviceWorker.ready).update()
  })
  await other.locator('#update').click()
  for (const page of [p, other]) {
    await page.waitForFunction(() => document.title === 'Scope.js 2' && window.scope)
    assert.equal(await page.evaluate(() => scope.fs.read('Desktop/lesson/main.js')), 'console.log(42)')
    assert.deepEqual(await page.evaluate(() => scope.scenes()), ['Код'])
  }
  console.log('✓ Обе вкладки перешли на новую сборку, файлы и сцены сохранились')
  assert.deepEqual(errors, [])
  assert.deepEqual(missing, [])
  console.log(
    '✓ Статическая сборка без API, изоляция, работа без сети, папка, сцены, восстановление окон и музыки',
  )
} finally {
  await b.close()
  server.close()
}
