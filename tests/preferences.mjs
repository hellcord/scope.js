import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { answer } from './dialogs.mjs'
const server = await preview({ preview: { host: '127.0.0.1', port: 4294 } })
let browser
try {
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('filechooser', () => errors.push('Системный диалог'))
  const dock = page.locator('#dock')
  const ids = () => dock.locator('button').evaluateAll((items) => items.map((b) => b.dataset.id))
  const item = (id) => dock.locator('[data-id="' + id + '"]')
  const settings = page.locator('[data-window=settings]')
  const section = (id) => settings.locator('[data-section=' + id + ']').click()
  const input = (name) => settings.locator('[name=' + name + ']')
  const action = (name) => settings.locator('[data-action=' + name + ']').click()
  await page.goto(server.resolvedUrls.local[0])
  await item('settings').click()
  const original = await ids()
  await page.evaluate(() =>
    scope.fs.write(
      'poster.svg',
      '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="green"/></svg>',
    ),
  )
  await action('upload')
  await page.locator('dialog [data-name="poster.svg"]').dblclick()
  await page.waitForFunction(() => JSON.parse(localStorage['scope:prefs']).paper === 'custom')
  await input('plainPanels').check()
  await input('reduceMotion').check()
  await section('desktop')
  await input('showDate').uncheck()
  await input('showSeconds').check()
  assert.match(await page.locator('#bar time').textContent(), /^\d\d:\d\d:\d\d$/)
  await section('dock')
  const align = input('dockAlign')
  await align.click()
  if (await align.evaluate((el) => getComputedStyle(el).appearance === 'base-select')) {
    assert.ok(await align.evaluate((el) => el.matches(':open')))
    await align.getByRole('option', { name: 'Слева' }).click()
    await align.click()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Escape')
    assert.equal(await align.inputValue(), 'left')
  } else {
    await page.keyboard.press('Escape')
    await align.selectOption('left')
  }
  await input('dockSize').fill('40')
  assert.equal((await item('editor').locator('span').boundingBox()).width, 40)
  // A no-op reorder must not freeze the catalog defaults into a custom list.
  const files = item('files')
  await files.dragTo(files, { sourcePosition: { x: 10, y: 20 }, targetPosition: { x: 32, y: 20 } })
  assert.equal(await page.locator('[data-app=files]').count(), 0)
  assert.equal(await page.evaluate(() => JSON.parse(localStorage['scope:prefs']).dockPins), null)
  assert.ok(await page.evaluate(() => scope.kill('dock')))
  await settings.locator('.pin-add select').selectOption('notes')
  await action('pin')
  assert.deepEqual(await ids(), [])
  await settings.locator('[data-pin=notes] [data-action=remove]').click()
  assert.ok(await settings.locator('[data-pin] [data-action=remove]:focus').count())
  await action('pin')
  await page.evaluate(() => scope.open('dock'))
  assert.equal((await ids()).at(-1), 'notes')
  await settings.locator('[data-pin=notes] [data-action=up]').click()
  assert.equal((await ids()).at(-2), 'notes')
  await item('notes').dragTo(item('files'))
  assert.equal((await ids())[0], 'notes')
  await item('notes').click()
  await item('notes').click({ button: 'right' })
  await page.locator('#menu').getByText('Открепить от дока').click()
  assert.equal((await ids()).at(-1), 'notes')
  await page.evaluate(() => scope.focus('settings'))
  await input('showRunning').uncheck()
  assert.deepEqual(await ids(), original)
  await input('noDock').check()
  assert.ok(await dock.isHidden())
  await input('noDock').uncheck()
  await page.click('#logo')
  await page.keyboard.press('t')
  await page.keyboard.press('i')
  assert.equal(await page.locator('#menu button:focus span').textContent(), 'Timer')
  await page.locator('#menu').getByText('Timer', { exact: true }).click({ button: 'right' })
  await page.locator('#menu').getByText('Закрепить в доке').click()
  assert.equal((await ids()).at(-1), 'timer')
  await page.locator('#bar').getByText('Съёмка').click()
  await page.locator('#menu').getByText('Сохранить сцену', { exact: true }).click()
  await answer(page, 'Оформление')
  await action('defaultDock')
  assert.deepEqual(await ids(), [...original, 'notes'])
  await page.evaluate(() => scope.scene(1))
  assert.equal((await ids()).at(-1), 'timer')
  await page.reload()
  await item('timer').waitFor()
  assert.equal(await page.locator('html').getAttribute('data-dock-align'), 'left')
  await page.setViewportSize({ width: 360, height: 640 })
  await item('timer').click()
  await page.locator('[data-window=timer]').waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.deepEqual(errors, [])
  console.log(
    '✓ Настройки, выбор обоев, закрепление, перенос, запущенные приложения, сцены и узкий экран',
  )
} finally {
  await browser?.close()
  await server.close()
}
