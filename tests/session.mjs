import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { preview } from 'vite'
const server = await preview({ preview: { host: '127.0.0.1', port: 4295 } })
let browser
try {
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  const p = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 1280, height: 800 } })
  p.setDefaultTimeout(7500)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(server.resolvedUrls.local[0])
  await p.locator('#startup').waitFor({ state: 'detached' })
  const ids = [
    'scenes',
    'files',
    'editor',
    'browser',
    'terminal',
    'monitor',
    'video',
    'music',
    'settings',
    'ast',
    'help',
    'about',
    'notes',
    'timer',
  ]
  for (const id of ids)
    await p.evaluate(async (id) => {
      await scope.open(id)
    }, id)
  const start = p
    .frameLocator('[data-window=timer] iframe.app-frame')
    .getByRole('button', { name: 'Старт' })
  // The host can receive pointer events until Chromium finishes compositing
  // the child frame. Retry hovering, never the state-changing click.
  const deadline = Date.now() + 5000
  do {
    await start.hover()
    if (await start.evaluate((button) => button.matches(':hover'))) break
    if (Date.now() >= deadline) throw Error('Указатель не попал в окно Timer')
  } while (true)
  await start.click()
  await p.locator('#timer-status').waitFor()
  const stats = () =>
    p.evaluate(() => [
      scope.ps().length,
      scope.windows().length,
      document.querySelectorAll('#dock .running').length,
    ])

  assert.deepEqual(await stats(), [ids.length + 3, ids.length, ids.length])
  for (const [service, selector] of [
    ['panel', '#bar'],
    ['dock', '#dock'],
  ]) {
    assert.ok(await p.evaluate((id) => scope.kill(id), service))
    await p.locator(selector).waitFor({ state: 'hidden' })
    assert.equal(await p.locator(selector + ' button').count(), 0)
    await p.evaluate(async (id) => {
      await scope.open(id)
      await scope.open(id)
    }, service)
    await p.locator(selector).waitFor({ state: 'visible' })
    assert.deepEqual(await stats(), [ids.length + 3, ids.length, ids.length])
  }
  await p.evaluate(() => scope.close('desktop'))
  await p.click('#recover')
  await p.locator('#timer-status').waitFor()
  assert.deepEqual(await stats(), [ids.length + 3, ids.length, ids.length])
  await p.click('#timer-status')
  await p.frameLocator('[data-window=timer] iframe.app-frame').locator('button[type=submit]').click()
  await p.reload()
  await p.locator('#startup').waitFor({ state: 'detached' })

  assert.deepEqual(await stats(), [ids.length + 3, ids.length, ids.length])
  await p.setViewportSize({ width: 360, height: 640 })
  await p.locator('#dock [data-id=about]').click()
  const frame = p.locator('.about iframe.app-frame')
  await frame.waitFor()
  assert.equal(await frame.getAttribute('sandbox'), 'allow-scripts')
  assert.equal(await frame.evaluate((el) => el.contentDocument), null)
  const about = p.frameLocator('.about iframe.app-frame')
  await about.getByRole('status').waitFor()
  assert.match(await about.getByRole('heading').innerText(), /Scope\.js v/)
  await p.frameLocator('.about iframe.app-frame').locator('[data-action=help]').click()
  const help = p.frameLocator('.help iframe.app-frame')
  await help.locator('summary').filter({ hasText: 'Таймер и секундомер' }).click()
  await help.locator('[data-open=timer]').click()
  await p.locator('.timer.focused').waitFor()
  await p.evaluate((ids) => {
    for (const id of ids) scope.close(id)
  }, ids)
  await p.waitForFunction(() => scope.windows().length === 0)

  assert.deepEqual(await stats(), [3, 0, 0])
  assert.deepEqual(errors, [])
  console.log(
    '✓ Все приложения, перезапуск Desktop, восстановление сессии, About → Help → Timer и завершение процессов',
  )
} finally {
  await browser?.close()
  await server.close()
}
