import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { answer } from './dialogs.mjs'
const server = await preview({ preview: { host: '127.0.0.1', port: 4296 } })
let browser
try {
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  const p = await browser.newPage({
    viewport: { width: 320, height: 560 },
    hasTouch: true,
    reducedMotion: 'reduce',
  })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(5000)
  await p.goto(server.resolvedUrls.local[0])
  await p.locator('#startup').waitFor({ state: 'detached', timeout: 45000 })
  const open = (id) =>
    p.evaluate(async (id) => {
      await scope.open(id)
    }, id)
  const menu = (name) => p.locator('#menu').getByText(name, { exact: true })
  const press = (key) => p.keyboard.press(key)
  await open('scenes')
  const win = p.locator('.window.scenes')
  const action = (id) => win.locator('[data-action=' + id + ']')
  const scenes = () => p.evaluate(() => JSON.parse(localStorage['scope:scenes']))
  const manage = async (i, name) => {
    await action('manage').nth(i).press('Enter')
    await menu(name).click()
  }
  assert.ok(await action('play').isDisabled())
  for (let i = 1; i <= 9; i++) {
    await action('saveScene').click()
    await answer(p, 'Дубль ' + i)
    await action('manage')
      .nth(i - 1)
      .waitFor()
  }
  assert.ok(await action('saveScene').isDisabled())
  const snapshot = (await scenes())[8]
  await manage(8, 'Переименовать…')
  await answer(p, 'Финал')
  await win.getByText('Финал', { exact: false }).waitFor()
  assert.deepEqual((await scenes())[8], { ...snapshot, name: 'Финал' })
  await manage(8, 'Переместить выше')
  assert.equal((await scenes())[7].name, 'Финал')
  assert.equal(await win.locator('.scene-row.selected').getAttribute('data-i'), '7')
  await manage(7, 'Перезаписать…')
  await press('Escape')
  await manage(7, 'Удалить…')
  await press('Escape')
  assert.equal((await scenes()).length, 9)
  await manage(7, 'Удалить…')
  await p.locator('dialog [type=submit]').click()
  assert.equal((await scenes()).length, 8)
  assert.ok(await action('saveScene').isEnabled())
  await win.locator('input').fill('')
  await action('play').click()
  assert.ok(await p.locator('#bar').isVisible())
  await win.locator('input').fill('1')
  await action('play').tap()
  await p.locator('#leave-recording').tap()
  assert.ok(await p.locator('#bar').isVisible())
  await open('about')
  await p.frameLocator('.about iframe.app-frame').locator('[data-action=help]').tap()
  await p.locator('.help.focused').waitFor()
  const help = p.frameLocator('.help iframe.app-frame')
  const search = help.getByRole('searchbox', { name: 'Поиск по справке' })
  await search.waitFor()
  await p.locator('.help .lights [data-action=close]').focus()
  await press('ControlOrMeta+f')
  await help.locator('input:focus').waitFor()
  await search.fill('нетсовпадений')
  await help.locator('.help-empty').waitFor()
  await search.fill('секундомер')
  assert.equal(await help.locator('details:visible').count(), 1)
  await press('Enter')
  assert.equal(await help.locator('summary:focus').count(), 1)
  await press('ControlOrMeta+f')
  assert.equal(await search.evaluate((e) => e.selectionEnd - e.selectionStart), 'секундомер'.length)
  await help.locator('[data-open=timer]').tap()
  await p.frameLocator('[data-window=timer] iframe.app-frame').locator('[aria-label=Минуты]').fill('0')
  await p.frameLocator('[data-window=timer] iframe.app-frame').locator('.reset').tap()
  assert.equal(
    await p.frameLocator('[data-window=timer] iframe.app-frame').locator('[role=timer]').textContent(),
    '05:00',
  )
  await p.frameLocator('[data-window=timer] iframe.app-frame').locator('[type=submit]').tap()
  await p.locator('#bar .overflow-menu').tap()
  await menu('Окно').tap()
  assert.equal(await menu('Развернуть или восстановить').count(), 0)
  await menu('Назад').tap()
  await menu('Окно').waitFor()
  await press('Escape')
  assert.deepEqual(errors, [])
  console.log(
    '✓ Девять сцен, смена порядка и названия, отмена удаления, касания, поиск в справке, узкое меню и таймер',
  )
} finally {
  await browser?.close()
  await server.close()
}
