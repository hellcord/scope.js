import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const server = await preview({ preview: { host: '127.0.0.1', port: 4273 } })
let browser
try {
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  const origin = server.resolvedUrls.local[0]
  page.setDefaultTimeout(25000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const images = []
  context.on('request', (req) => {
    if (req.url().includes('/_linux/scope-')) images.push(req.url())
    if (req.url().startsWith('https://')) errors.push(req.url())
  })
  // Fail both startup attempts and the first explicit run in the editor.
  await context.route('**/_linux/scope-*.bin', (route) => route.fulfill({ body: 'truncated' }), {
    times: 3,
  })
  await page.goto(origin)
  const splash = page.locator('#startup')
  await splash.getByText(/повреждён/).waitFor()
  assert.equal(await page.locator('#logo').count(), 0)
  assert.equal(await page.evaluate(() => !!window.scope), false)
  await Promise.all([
    page.waitForEvent('domcontentloaded'),
    splash.getByText('Повторить запуск').click(),
  ])
  await splash.getByText(/повреждён/).waitFor()
  assert.equal(images.length, 2)
  await splash.getByText('Открыть рабочий стол').click()
  await splash.waitFor({ state: 'detached' })
  console.log('✓ При ошибке загрузки доступны повторная попытка и вход на рабочий стол')
  await page.waitForFunction(() => window.scope && navigator.serviceWorker.controller)
  await page.evaluate(async () => {
    scope.fs.write(
      'once.cjs',
      `
      const fs=require('node:fs')
      fs.appendFileSync('/home/user/starts.txt','x')
      console.log('starts='+fs.readFileSync('/home/user/starts.txt','utf8').length)
    `,
    )
    await scope.open('editor', 'once.cjs')
  })
  await page.waitForTimeout(900)
  assert.equal(images.length, 2)
  await page.locator('.editor .tabs .selected').press('F5')
  await page
    .locator('.connecting')
    .getByText(/повреждён/)
    .waitFor()
  await page.locator('.connecting [data-action=retry]').click()
  const output = page.locator('.terminal.focused .tty.bash')
  await output.getByText('starts=1', { exact: true }).first().waitFor()
  await output.getByText(/❯\s*$/).first().waitFor()
  assert.equal(images.length, 4)
  console.log('✓ После обрыва установки повторный запуск выполняет файл ровно один раз')
  const bash = page.locator('.tty.bash')
  await bash.locator('textarea').focus()
  await page.keyboard.type('bun -e "console.log(6*7)"')
  await page.keyboard.press('Enter')
  await bash.locator('.xterm-rows').getByText('42', { exact: true }).first().waitFor()
  await page.waitForFunction(() => scope.fs.read('starts.txt') === 'x')
  await context.setOffline(true)
  await page.reload()
  await page.waitForFunction(() => window.scope)
  await splash.waitFor({ state: 'detached' })
  await page.waitForFunction(() => scope.ps().some((proc) => proc.id === 'desktop' && proc.pid))
  await page.evaluate(() => scope.open('editor', 'once.cjs'))
  await page.locator('.editor .tabs .selected').press('F5')
  await output.getByText('starts=2', { exact: true }).first().waitFor()
  await output.getByText(/❯\s*$/).first().waitFor()
  assert.equal(images.length, 4)
  assert.deepEqual(errors, [])
  console.log('✓ Bun, повторная загрузка без сети, Node.js и сохранение диска Linux')
} catch (error) {
  if (browser?.contexts().length)
    console.log(
      await browser
        .contexts()[0]
        .pages()[0]
        .evaluate(() =>
          [...document.querySelectorAll('.tty .xterm-rows,.connecting,#toast')].map((e) =>
            e.innerText.trim().slice(-360),
          ),
        ),
    )
  throw error
} finally {
  await browser?.close()
  await server.close()
}
