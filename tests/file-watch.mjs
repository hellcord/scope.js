import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'

const server = await preview({ preview: { host: '127.0.0.1', port: 4386 } })
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
page.setDefaultTimeout(9000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const files = page.locator('.files').first()
const row = (name) => files.locator('[data-entry$="/' + name + '"]')
const path = files.getByLabel('Путь')
const bash = page.locator('.tty.bash').last()
async function command(line) {
  await page.evaluate(() => scope.focus('terminal'))
  await bash.locator('textarea').focus()
  await page.keyboard.type(line)
  await page.keyboard.press('Enter')
}
try {
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => window.scope)
  await page.evaluate(async () => {
    for (const w of scope.windows()) scope.close(w.key)
    scope.fs.write('Documents/watch/a.js', 'a')
    for (let i = 0; i < 60; i++) scope.fs.write('Documents/watch/x' + i + '.txt', '.')
    await scope.open('files', 'Documents/watch')
  })
  await row('a.js').waitFor()
  assert.equal(await files.locator('[data-action=refresh]').count(), 0)
  await page.locator('#bar').getByText('Вид', { exact: true }).click()
  assert.equal(await page.locator('#menu').getByText('Обновить', { exact: true }).count(), 0)
  await page.keyboard.press('Escape')
  const list = files.locator('.volume .list')
  await list.focus()
  await page.keyboard.press('Shift+F10')
  await page.locator('#menu').getByText('Новая папка', { exact: true }).waitFor()
  assert.equal(await page.locator('#menu').getByText('Обновить', { exact: true }).count(), 0)
  await page.keyboard.press('Escape')
  await row('x40.txt').locator('button').click()
  const top = await list.evaluate((el) => el.scrollTop)
  assert.ok(top > 0)
  const button = await row('x40.txt').locator('button').elementHandle()
  await page.evaluate(() => scope.fs.write('Documents/watch/z.txt', 'z'))
  await row('z.txt').waitFor()
  assert.equal(
    await button.evaluate(
      (el) => el.isConnected && el === document.activeElement && el.ariaPressed === 'true',
    ),
    true,
  )
  assert.equal(await list.evaluate((el) => el.scrollTop), top)
  await path.fill('/home/not-finished')
  await page.evaluate(() => scope.fs.write('Documents/watch/b.txt', 'b'))
  await row('b.txt').waitFor()
  assert.equal(await path.inputValue(), '/home/not-finished')
  await page.evaluate(() => scope.open('editor', 'Documents/watch/a.js'))
  await page.locator('.editor .monaco-editor textarea.inputarea').focus()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText('abcdef')
  await row('a.js').getByText('6 Б', { exact: true }).waitFor()
  assert.equal(await row('x40.txt').locator('button').getAttribute('aria-pressed'), 'true')
  await page.evaluate(() =>
    scope.disk.move('/home/user/Documents/watch', '/home/user/Documents/changed'),
  )
  await page.waitForFunction(
    () => document.querySelector('.files [aria-label="Путь"]').value === '/home/user/Documents/changed',
  )
  console.log('✓ Editor, selection, focus, scroll, path editing and folder relocation')
  await page.evaluate(() => scope.focus('files'))
  const search = files.getByLabel('Найти файл')
  await search.fill('nested')
  await page.evaluate(() => scope.open('terminal'))
  await bash.locator('.xterm-rows').getByText(/❯/).first().waitFor()
  await command('mkdir -p Documents/changed/sub; echo ok > Documents/changed/sub/nested.txt')
  await row('sub/nested.txt').waitFor()
  assert.equal(await search.inputValue(), 'nested')
  await command('rm Documents/changed/sub/nested.txt')
  await row('sub/nested.txt').waitFor({ state: 'detached' })
  await page.evaluate(() => scope.focus('files'))
  await search.fill('')
  await page.evaluate(() =>
    scope.fs.write(
      'Documents/changed/demo.app/manifest.json',
      JSON.stringify({ title: 'Demo', main: 'src/start.js' }),
    ),
  )
  const demo = row('demo.app')
  const missing = demo.getByText('Нет точки входа')
  await missing.waitFor()
  await page.evaluate(() =>
    scope.fs.write('Documents/changed/demo.app/src/start.js', 'export default () => {}'),
  )
  await missing.waitFor({ state: 'detached' })
  await demo.getByText('Demo', { exact: true }).waitFor()
  await page.evaluate(() => scope.disk.remove('/home/user/Documents/changed/demo.app/src/start.js'))
  await missing.waitFor()
  await list.focus()
  await page.keyboard.press('F5')
  assert.equal(await button.evaluate((el) => !!el.ownerDocument.defaultView.scope), true)
  console.log('✓ Live .app entry state and F5 without a page reload')
  await page.keyboard.press('Alt+n')
  await page.locator('.files').nth(1).locator('[data-entry$="/a.js"]').waitFor()
  await page.evaluate(() => scope.fs.write('Documents/changed/new.txt', 'one'))
  await page.waitForFunction(
    () => document.querySelectorAll('.files [data-entry$="/new.txt"]').length === 2,
  )
  await page.evaluate(() =>
    scope.close(scope.windows().find((w) => w.id === 'files' && w.key !== 'files').key),
  )
  console.log('✓ Recursive search, background shell and two Explorer windows')
  await page.evaluate(() => scope.open('files', '/tmp'))
  await page.waitForFunction(() => document.querySelector('.files [aria-label="Путь"]').value === '/tmp')
  assert.equal(await row('scope-bashrc').count(), 0)
  await command(
    'sleep 0.3; ps -o comm | grep -c ^inotifyd$ > watchers; (sleep 0.3; echo abc > /tmp/guest.txt) &',
  )
  await page.waitForFunction(() => scope.fs.read('watchers')?.trim())
  assert.equal(await page.evaluate(() => scope.fs.read('watchers').trim()), '1')
  await row('guest.txt').getByText('4 Б', { exact: true }).waitFor()
  await command('printf 12345 >> /tmp/guest.txt')
  await row('guest.txt').getByText('9 Б', { exact: true }).waitFor()
  await command('mv /tmp/guest.txt /tmp/renamed.txt')
  await row('renamed.txt').waitFor()
  await row('guest.txt').waitFor({ state: 'detached' })
  await command('rm /tmp/renamed.txt')
  await row('renamed.txt').waitFor({ state: 'detached' })
  await page.evaluate(() => scope.close('files'))
  await command('sleep 0.3; ps -o comm | grep -c ^inotifyd$ > remaining')
  await page.waitForFunction(() => scope.fs.read('remaining')?.trim())
  assert.equal(await page.evaluate(() => scope.fs.read('remaining').trim()), '0')
  assert.deepEqual(errors, [])
  console.log('✓ Linux inotify, create, append, rename, delete, watcher teardown')
} catch (e) {
  console.error(
    errors,
    await files
      .locator('.volume')
      .innerText({ timeout: 500 })
      .catch(() => ''),
    await bash
      .locator('.xterm-rows')
      .innerText({ timeout: 500 })
      .catch(() => ''),
  )
  throw e
} finally {
  await browser.close()
  await server.close()
}
