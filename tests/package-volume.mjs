import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { readFile, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

const server = await preview({ preview: { host: '127.0.0.1', port: 4337 } })
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
const page = await browser.newPage({ viewport: { width: 1366, height: 840 }, reducedMotion: 'reduce' })
page.setDefaultTimeout(15000)
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
try {
  const expected = {}
  const paths = await readdir('apps', { recursive: true, withFileTypes: true })
  for (const entry of paths) {
    if (!entry.isFile() || entry.name.startsWith('.')) continue
    const path = entry.parentPath + '/' + entry.name
    expected['/apps' + path.slice('apps'.length)] = createHash('sha256')
      .update(await readFile(path))
      .digest('hex')
  }
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => window.scope)
  const disk = await page.evaluate(async () => {
    const result = {}
    async function visit(dir) {
      for (const entry of await scope.disk.list(dir)) {
        const path = dir + '/' + entry.name
        if (entry.directory) await visit(path)
        else {
          const hash = await crypto.subtle.digest('SHA-256', await scope.disk.readFile(path))
          result[path] = Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join(
            '',
          )
        }
      }
    }
    if (!(await scope.disk.list('/')).some(({ name }) => name === 'apps')) throw Error('Missing /apps')
    await visit('/apps')
    return result
  })
  assert.deepEqual(disk, expected)
  await assert.rejects(
    page.evaluate(() => scope.disk.writeFile('/apps/test.txt', 'no')),
    /только для чтения/,
  )
  await page.evaluate(() => scope.open('terminal'))
  const bash = page.locator('.tty.bash')
  await bash.locator('.xterm-rows').getByText(/❯/).first().waitFor()
  await bash.locator('textarea').focus()
  await page.keyboard.type(
    'mount | grep "on /apps type 9p" > mount.txt; find /apps -type f -exec sha256sum {} + > sums.txt; touch /apps/test.txt 2> denial.txt; echo $? > exit.txt',
  )
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !!scope.fs.read('exit.txt'))
  const [mount, listing, denied, exit] = await page.evaluate(() =>
    ['mount', 'sums', 'denial', 'exit'].map((name) => scope.fs.read(name + '.txt')),
  )
  assert.match(mount, /type 9p \(ro[,)]/)
  assert.notEqual(exit.trim(), '0')
  assert.match(denied, /read-only/i)
  const sums = Object.fromEntries(
    listing
      .trim()
      .split('\n')
      .map((line) => [line.slice(66), line.slice(0, 64)]),
  )
  assert.deepEqual(sums, expected)
  console.log(
    '✓ /apps ·',
    Object.keys(sums).length,
    'файлов, SHA-256 в Linux, Explorer и исходниках совпадают, запись запрещена',
  )
  await page.evaluate(() => scope.open('files'))
  const files = page.locator('.files.focused')
  await files.locator('[data-action=apps]').click()
  const folder = (path) => files.locator('[data-entry="/apps/' + path + '"]')
  await folder('timer.app').waitFor()
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/apps.png' })
  assert.equal(await folder('files.app').locator('span').innerText(), 'Explorer')
  assert.equal(
    await files
      .locator('.list')
      .getByText(/\.app$/)
      .count(),
    0,
  )
  const menu = (label) => page.locator('#menu').getByText(label, { exact: true }).click()
  await folder('notes.app').click({ button: 'right' })
  await menu('Копировать')
  await files.locator('[data-action=desktop]').click()
  await files.locator('.list').click({ button: 'right', position: { x: 50, y: 270 } })
  await menu('Вставить')
  const copy = files.locator('[data-entry="/home/user/Desktop/notes.app"]')
  await copy.getByText('Notes', { exact: true }).waitFor()
  await page.waitForFunction(() => !!scope.fs.read('Desktop/notes.app/style.css'))
  assert.ok(
    await page.evaluate(async () => {
      for (const { name } of await scope.disk.list('/apps/notes.app')) {
        if (
          scope.fs.read('Desktop/notes.app/' + name) !==
          (await scope.disk.readFile('/apps/notes.app/' + name, 'utf8'))
        )
          return false
      }
      return true
    }),
  )
  await copy.click({ button: 'right' })
  await menu('Показать содержимое')
  await files.locator('[data-entry$="/notes.app/manifest.json"] [data-action=read]').dblclick()
  await page.locator('.editor .tabs .selected[data-path="Desktop/notes.app/manifest.json"]').waitFor()
  await page.evaluate(() => {
    const file = 'Desktop/notes.app/manifest.json'
    const spec = JSON.parse(scope.fs.read(file))
    scope.fs.write(file, JSON.stringify({ ...spec, title: 'Дневник', icon: 'music' }))
  })
  await page
    .locator('.shortcut[data-entry="/home/user/Desktop/notes.app"]')
    .getByText('Дневник')
    .waitFor()
  await page.evaluate(() => scope.open('files', 'Desktop'))
  await copy.getByText('Дневник').dblclick()
  await page.frameLocator('[data-app=draft_notes] iframe').locator('textarea').fill('Локальная копия')
  await page.evaluate(() => scope.focus('files'))
  await files.locator('[data-action=apps]').click()
  await folder('notes.app').getByText('Notes', { exact: true }).waitFor()
  await folder('timer.app').locator('[data-action=cd]').dblclick()
  await page.locator('.timer.focused').waitFor()
  await page.evaluate(() => scope.focus('files'))
  await files.locator('[data-action=apps]').click()
  await folder('about.app').click({ button: 'right' })
  await menu('Показать содержимое')
  await folder('about.app/main.ts').locator('[data-action=read]').dblclick()
  const tab = page.locator('.editor .tabs .selected[data-path="/apps/about.app/main.ts"]')
  await tab.waitFor()
  await tab.press('F5')
  await page.locator('.about.focused').waitFor()
  await page.frameLocator('.about iframe.app-frame').locator('[data-action=sources]').click()
  await folder('timer.app').waitFor()
  await page.evaluate(async () => {
    await scope.disk.copy('/apps/timer.app', '/home/user/timer.app')
    const manifest = JSON.parse(scope.fs.read('timer.app/manifest.json'))
    scope.fs.write('timer.app/manifest.json', JSON.stringify({ ...manifest, title: 'Мой таймер' }))
    await scope.open('files', '/home/user')
  })
  await files.getByText('Мой таймер', { exact: true }).dblclick()
  const timerCopy = page.frameLocator('[data-app=draft_timer] iframe.app-frame')
  await timerCopy.locator('button[type=submit]').waitFor()
  assert.equal(
    await timerCopy.locator('body').evaluate(() => window.scopeApp.params?.reportStatus),
    undefined,
  )
  await page.evaluate(async () => {
    scope.close('draft_timer')
    scope.fs.write('timer.app/extra.js', "document.body.textContent='Второе окно'")
    scope.fs.write(
      'timer.app/main.ts',
      `
      export default async function main({BrowserWindow}){
        if(window===parent) throw Error('Главный скрипт не изолирован')
        await new BrowserWindow().loadFile('renderer.tsx')
        await new BrowserWindow().loadFile('extra.js')
      }`,
    )
    await scope.open('editor', 'timer.app/main.ts')
  })
  await page.locator('.editor .tabs .selected[data-path="timer.app/main.ts"]').press('F5')
  await page
    .frameLocator('[data-window=draft_timer] iframe.app-frame')
    .locator('button[type=submit]')
    .waitFor()
  await page.frameLocator('[data-window="draft_timer:2"] iframe').getByText('Второе окно').waitFor()
  assert.ok(
    await page.evaluate(
      async () => !(await scope.disk.readFile('/apps/timer.app/main.ts', 'utf8')).includes('extra.js'),
    ),
  )
  console.log('✓ Локальный main.ts открывает исходный Timer и независимое окно из JS')
  await page.evaluate(() => scope.open('files', '/apps/runtime.app'))
  await folder('runtime.app/main.js').locator('[data-action=read]').dblclick()
  await page.locator('.editor .tabs .selected[data-path="/apps/runtime.app/main.js"]').press('F5')
  await page.frameLocator('[data-app=draft_runtimeinfo] iframe').getByText('Ядро Linux').waitFor()
  await page.evaluate(() => scope.disk.copy('/apps/notes.app', '/home/user/notecopy.app'))
  assert.ok(await page.evaluate(() => scope.fs.read('notecopy.app/main.js').includes('std:main')))
  assert.deepEqual(errors, [])
  console.log('✓ Explorer → Программы, запуск, исходники → Editor → F5, пример и копия')
} catch (error) {
  console.error(
    errors,
    await page
      .locator('#toast,.tty,#startup,.files .list')
      .allInnerTexts()
      .then((rows) => rows.map((row) => row.slice(-350))),
  )
  throw error
} finally {
  await browser.close()
  await server.close()
}
