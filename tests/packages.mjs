import { answer } from './dialogs.mjs'
import { dropData } from './drop.mjs'
import { zipSync, strToU8 } from 'fflate'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const server = process.env.TEST_SITE
  ? null
  : await preview({ preview: { host: '127.0.0.1', port: 4262 } })
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
})
const errors = []
async function setup() {
  const p = await browser.newPage({ viewport: { width: 1250, height: 840 } })
  p.setDefaultTimeout(5800)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (req) => {
    if (/^https?:/.test(req.url()) && !req.url().startsWith('http://127.0.0.1')) errors.push(req.url())
  })
  await p.goto(process.env.TEST_SITE || server.resolvedUrls.local[0])
  await p.waitForFunction(() => window.scope)
  await p.waitForFunction(() => navigator.serviceWorker.controller)
  await p.context().setOffline(true)
  return p
}
async function fileAction(p, text) {
  await p.locator('#bar').getByText('Файл', { exact: true }).click()
  await p.locator('#menu').getByText(text, { exact: true }).click()
}
try {
  const p = await setup()
  await p.click('[data-id=files]')
  await p.click('.files [data-action=disk]')
  assert.equal(await p.locator('.files [data-action=code]').count(), 0)
  assert.equal(
    await p.evaluate(async () =>
      (await scope.disk.list('/home/user')).some((item) => item.name === 'scope'),
    ),
    false,
  )
  await p.dblclick('.files [data-entry="/home/user/Documents"] [data-action=cd]')
  await fileAction(p, 'Новый файл')
  await answer(p, 'Моя программа')
  const area = p.locator('.volume textarea')
  await area.fill('Запись на диск')
  await p.click('.volume [data-action=write]')
  await p.getByText('Сохранено', { exact: true }).waitFor()
  await p.click('.volume [data-action=back]')
  await p.locator('[data-entry="/home/user/Documents/Моя программа"]').waitFor()
  await p.evaluate(async () => {
    await scope.disk.mkdir('/home/user/lesson')
    await scope.disk.writeFile('/home/user/lesson/test.bin', new Uint8Array([0, 128, 255]))
    await scope.disk.writeFile('/home/user/linked.js', 'let x=2')
  })
  assert.equal(await p.evaluate(() => scope.fs.read('linked.js')), 'let x=2')
  await p.click('.files [data-action=apps]')
  await fileAction(p, 'Новое приложение…')
  await answer(p, 'demo')
  await answer(p, 'Моя программа')
  await p.waitForFunction(() => scope.fs.read('apps/demo.app/manifest.json'))
  await p.locator('.editor .tabs .selected').press('F5')
  const draft = p.frameLocator('[data-app=draft_demo] iframe')
  await draft.locator('textarea').fill('черновик')
  await draft.getByText('Сохранено').waitFor()
  const [name] = await Promise.all([
    draft.locator('body').evaluate(() => scopeApp.dialogs.ask('Название', 'Исходное')),
    answer(p, 'Заметка'),
  ])
  assert.equal(name, 'Заметка')
  const [approved] = await Promise.all([
    draft.locator('body').evaluate(() => scopeApp.dialogs.approve('Применить?')),
    p.locator('dialog').getByText('Отмена').click(),
  ])
  assert.equal(approved, false)
  await p.locator('.app-menubar').getByText('Текст', { exact: true }).click()
  await p.locator('#menu').getByText('Выделить всё').click()
  assert.equal(await draft.locator('textarea').evaluate((n) => n.selectionEnd - n.selectionStart), 8)
  assert.equal(
    await draft.locator('body').evaluate(() => {
      try {
        return !!parent.scope
      } catch {
        return false
      }
    }),
    false,
  )
  await p.locator('[data-app=draft_demo] [data-action=close]').click()
  await p.locator('.editor [data-action=install]').click()
  await p.waitForFunction(() => scope.packages.list()[0]?.id === 'demo')
  await p.click('#logo')
  await p.locator('#menu').getByText('Моя программа').click()
  const pinned = p.locator('#dock [data-id=demo]')
  await pinned.click({ button: 'right' })
  await p.locator('#menu').getByText('Закрепить в доке').click()
  assert.ok(await p.evaluate(() => JSON.parse(localStorage['scope:prefs']).dockPins.includes('demo')))
  const app = p.frameLocator('[data-app=demo] iframe')
  assert.equal(await app.locator('textarea').inputValue(), '')
  await app.locator('textarea').fill('Сохраняется')
  await app.getByText('Сохранено').waitFor()
  await p.evaluate(() => {
    const path = 'apps/demo.app/renderer.jsx'
    scope.fs.write('apps/demo.app/lib/value.js', 'export const value = "Версия 2"')
    scope.fs.write(
      path,
      "import {value} from './lib/value.js'\n" +
        scope.fs.read(path).replace('Символов · {[...text].length}', '{value}'),
    )
  })
  const download = p.waitForEvent('download')
  await fileAction(p, 'Скачать папку ZIP')
  const file = await download
  const buffer = await readFile(await file.path())
  assert.equal(file.suggestedFilename(), 'demo.app.zip')
  await p.reload()
  await p.waitForFunction(() => window.scope)
  assert.deepEqual(
    await p.evaluate(async () => Array.from(await scope.disk.readFile('/home/user/lesson/test.bin'))),
    [0, 128, 255],
  )
  assert.equal(
    await p.evaluate(() => scope.disk.readFile('/home/user/Documents/Моя программа', 'utf8')),
    'Запись на диск',
  )
  console.log('✓ Диск · создание, редактирование, двоичные файлы, перезагрузка, домашняя папка')
  await app.getByText('Символов · 11').waitFor()
  assert.equal(await app.locator('textarea').inputValue(), 'Сохраняется')
  assert.ok(await p.evaluate(() => scope.kill(scope.ps().find((p) => p.id === 'demo').task)))
  await p.locator('[data-app=demo]').waitFor({ state: 'detached' })
  const other = await setup()
  async function unzip(dir) {
    await dropData(other, '#stage', 'demo.app.zip', buffer, 'application/zip')
    await other.waitForFunction((d) => scope.fs.read(d + '/main.js'), dir)
  }
  await unzip('demo.app')
  await other.evaluate(async () => {
    await scope.packages.install('demo.app/')
    await scope.open('demo')
  })
  await other.frameLocator('[data-app=demo] iframe').getByText('Версия 2').waitFor()
  await other.evaluate(() => scope.fs.write('demo.app/main.js', 'мои правки'))
  await unzip('demo-2.app')
  assert.equal(await other.evaluate(() => scope.fs.read('demo.app/main.js')), 'мои правки')
  const data = Object.fromEntries(
    Array.from({ length: 210 }, (_, i) => ['src/f' + i + '.js', strToU8('export default ' + i)]),
  )
  data['large.txt'] = strToU8('a'.repeat(650000))
  await dropData(other, '#stage', 'large.zip', zipSync(data), 'application/zip')
  await other.waitForFunction(() => scope.fs.read('large/large.txt')?.length === 650000)
  assert.equal(await other.evaluate(() => scope.fs.read('large/src/f209.js')), 'export default 209')
  await p.evaluate(async () => {
    await scope.packages.install('apps/demo.app/')
    await scope.open('demo')
  })
  await app.getByText('Версия 2').waitFor()
  assert.equal(await app.locator('textarea').inputValue(), 'Сохраняется')
  await Promise.all([
    p.evaluate(() => scope.packages.remove('demo')),
    p.locator('dialog [type=submit]').click(),
  ])
  assert.deepEqual(await p.evaluate(() => scope.packages.list()), [])
  assert.equal(await pinned.count(), 0)
  assert.ok(await p.evaluate(() => !JSON.parse(localStorage['scope:prefs']).dockPins.includes('demo')))
  assert.deepEqual(errors, [])
  console.log(
    '✓ Пакеты · создание, изоляция, запуск, установка, сохранение, остановка, обмен ZIP, повторный импорт',
  )
} finally {
  await browser.close()
  await server?.close()
}
