import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'

const server = await preview({
  build: { outDir: process.env.TEST_DIST || 'dist' },
  preview: { host: '127.0.0.1', port: 4293 },
})
let browser
try {
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.clock.install()
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => window.scope)
  await page.evaluate(async () => {
    await scope.open('timer')
  })
  const win = page.locator('[data-window=timer]')
  const app = win.frameLocator('iframe.app-frame')
  assert.equal(await app.locator('body').evaluate(() => window.origin), 'null')
  const press = (name) => app.getByRole('button', { name, exact: true }).click()
  const status = page.locator('#timer-status')
  const display = app.locator('[role=timer]')
  await app.getByLabel('Минуты').fill('0')
  await app.getByLabel('Секунды').fill('60')
  assert.ok(await app.getByRole('button', { name: 'Старт' }).isDisabled())
  await app.getByLabel('Секунды').fill('10')
  await press('Старт')
  await page.clock.fastForward(3000)
  await press('Пауза')
  const paused = await display.textContent()
  assert.match(paused, /00:0[5-7]/)
  await status.filter({ hasText: 'Ⅱ ' + paused }).waitFor()
  await page.clock.fastForward(12000)
  assert.equal(await display.textContent(), paused)
  await press('Продолжить')
  await win.getByRole('button', { name: 'Свернуть' }).click()
  await win.waitFor({ state: 'hidden' })
  await page.evaluate(() => scope.record(true))
  await page.clock.fastForward(14000)
  assert.equal(await display.textContent(), '00:00')
  await status.filter({ hasText: '00:00' }).waitFor({ state: 'attached' })
  assert.notEqual(await page.locator('#toast').textContent(), 'Время вышло')
  await page.evaluate(() => scope.record(false))
  assert.equal(await status.textContent(), '00:00')
  await status.click()
  await press('Повторить')
  assert.equal(await display.textContent(), '00:10')
  await page.clock.fastForward(12000)
  await page.locator('#toast').filter({ hasText: 'Время вышло' }).waitFor({ state: 'attached' })
  await press('Сброс')
  assert.equal(await display.textContent(), '00:10')
  await press('Секундомер')
  await press('Старт')
  await page.clock.fastForward(3601000)
  await press('Отсечка')
  assert.match(await app.locator('li').textContent(), /^01:00:0[1-3]\.\d{2}$/)
  await press('Пауза')
  await press('Сброс')
  assert.equal(await app.locator('li').count(), 0)
  await press('Старт')
  await win.getByRole('button', { name: 'Закрыть' }).click()
  await page.clock.fastForward(2000)
  assert.equal(await win.count(), 0)
  assert.ok(await status.isHidden())
  assert.deepEqual(errors, [])
  console.log('✓ Таймер, пауза, сворачивание, тихая запись, повтор и отсечки')
} finally {
  await browser?.close()
  await server.close()
}
