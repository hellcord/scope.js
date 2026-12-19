import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { strict as assert } from 'node:assert'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { dropFiles, dropData } from './drop.mjs'

const server = await preview({ preview: { host: '127.0.0.1', port: 4289 } })
const b = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
const p = await b.newPage({ viewport: { width: 1380, height: 840 }, reducedMotion: 'reduce' })
p.setDefaultTimeout(5800)
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
const win = (id) => p.locator('[data-window="' + id + '"]')
const first = win('files'),
  second = win('files:2')
const row = (w, name) => w.locator('.volume-row[data-entry$="/' + name + '"]')
const button = (w, key) => w.locator('[data-action="' + key + '"]')
const bytes = async (path) => p.evaluate(async (path) => [...(await scope.disk.readFile(path))], path)
const tmp = await mkdtemp(join(tmpdir(), 'scope-learning-'))
try {
  await p.goto(server.resolvedUrls.local[0])
  await p.waitForFunction(() => window.scope && navigator.serviceWorker.controller)
  const response = await p.request.put(new URL('/fs/manifest.json', p.url()).href, { data: 'no' })
  assert.equal(response.status(), 405)
  await p.context().setOffline(true)
  await p.click('#dock [data-id=files]')
  await button(first, 'documents').click()
  await p.keyboard.press('Alt+Shift+ArrowLeft')
  await p.keyboard.press('Alt+n')
  await second.waitFor()
  await button(second, 'desktop').click()
  await p.keyboard.press('Alt+Shift+ArrowRight')
  assert.equal(await first.getByLabel('Путь').inputValue(), '/home/user/Documents')
  assert.equal(await second.getByLabel('Путь').inputValue(), '/home/user/Desktop')
  const data = [255, 0, 254, 1, 16, 19]
  await dropData(
    p,
    '[data-window="files"] .volume',
    'report.bin',
    Buffer.from(data),
    'application/octet-stream',
  )
  await row(first, 'report.bin').waitFor()
  await row(first, 'report.bin').dragTo(second.locator('.list'), { targetPosition: { x: 120, y: 205 } })
  await row(second, 'report.bin').waitFor()
  await row(first, 'report.bin').waitFor({ state: 'detached' })
  assert.deepEqual(await bytes('/home/user/Desktop/report.bin'), data)
  await p.keyboard.down('Alt')
  await row(second, 'report.bin').dragTo(first.locator('.list'), { targetPosition: { x: 125, y: 211 } })
  await p.keyboard.up('Alt')
  await row(first, 'report.bin').waitFor()
  await row(second, 'report.bin').waitFor()
  assert.deepEqual(await bytes('/home/user/Documents/report.bin'), data)
  const folder = join(tmp, 'web')
  await mkdir(join(folder, '.git'), { recursive: true })
  await mkdir(join(folder, 'node_modules', 'missing'), { recursive: true })
  await writeFile(join(folder, '.git', 'index'), Buffer.from(data))
  await writeFile(join(folder, '.env'), 'hello')
  await writeFile(join(folder, '.DS_Store'), Buffer.from(data))
  await writeFile(join(folder, 'node_modules', 'package.js'), '42')
  await dropFiles(p, '[data-window="files:2"] .volume .list', [folder])
  await row(second, 'web').waitFor()
  assert.deepEqual(await bytes('/home/user/Desktop/web/.git/index'), data)
  assert.deepEqual(await bytes('/home/user/Desktop/web/.DS_Store'), data)
  assert.equal(await p.evaluate(() => scope.fs.read('Desktop/web/node_modules/package.js')), '42')
  assert.equal(await p.evaluate(() => scope.fs.read('Desktop/web/.env')), 'hello')
  await p.reload()
  await row(second, 'web').waitFor()
  await row(first, 'report.bin').waitFor()
  assert.equal(await p.evaluate(() => scope.ps().filter((proc) => proc.app === 'files').length), 2)
  assert.deepEqual(await bytes('/home/user/Desktop/web/.git/index'), data)
  console.log(
    '✓ Два окна, перенос и копирование мышью, скрытые и двоичные файлы, восстановление без сети',
  )
  assert.equal(await button(first, 'lessons').count(), 0)
  await first.getByLabel('Путь').fill('/mnt/hellcord')
  await first.getByLabel('Путь').press('Enter')
  await p.locator('#bar').getByText('Переход', { exact: true }).click()
  assert.equal(
    await p
      .locator('#menu')
      .getByText(/Практикум/)
      .count(),
    0,
  )
  await p.keyboard.press('Escape')
  await row(first, 'web-audio').waitFor()
  for (const method of ['writeFile', 'mkdir', 'remove', 'move', 'copy']) {
    await assert.rejects(
      p.evaluate(async (method) => {
        const path = '/mnt/hellcord/web-audio/index.html'
        if (method === 'copy') return scope.disk.copy('/home/user/Documents/report.bin', path)
        if (method === 'move') return scope.disk.move(path, '/home/user/Documents/target.html')
        return scope.disk[method](path, 'abc')
      }, method),
      /только для чтения/,
    )
  }
  await row(first, 'web-audio').dragTo(second.locator('.list'), { targetPosition: { x: 135, y: 252 } })
  await row(second, 'web-audio').waitFor()
  await row(first, 'web-audio').waitFor()
  await row(second, 'web-audio').click({ button: 'right' })
  await p.locator('#menu').getByText('Открыть в редакторе', { exact: true }).click()
  await p.locator('.editor .tabs [data-path="Desktop/web-audio/index.html"]').waitFor()
  await p.keyboard.press('F5')
  await win('browser').locator('.guest iframe').waitFor()
  const frame = win('browser').frameLocator('.guest iframe')
  await frame.locator('button').first().waitFor()
  const panel = win('browser').locator('.devtools')
  assert.ok(await panel.isHidden())
  await p.keyboard.press('F12')
  await panel.waitFor()
  await p.click('#dock [data-id=editor]')
  await p.keyboard.press('F5')
  await win('browser').waitFor()
  await frame.locator('button').first().waitFor()
  assert.ok(await panel.isVisible())
  await p.keyboard.press('F12')
  await panel.waitFor({ state: 'hidden' })
  await p.click('#dock [data-id=editor]')
  await p.keyboard.press('F5')
  await win('browser').waitFor()
  await frame.locator('button').first().waitFor()
  assert.ok(await panel.isHidden())
  console.log('✓ Копирование с диска только для чтения, запуск HTML и ручное управление DevTools')
  assert.equal(await p.locator('#dock [data-id=youtube]').count(), 0)
  assert.deepEqual(errors, [])
} catch (error) {
  console.error(errors)
  await p.screenshot({ path: '/tmp/learn-fail.png' })
  throw error
} finally {
  await b.close()
  await server.close()
  await rm(tmp, { recursive: true, force: true })
}
