import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'

// Native ESM in development can reveal initialization cycles masked by bundling.
const server = await createServer({ server: { host: '127.0.0.1', port: 5257 } })
let browser
try {
  await server.listen()
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', (error) => {
    console.error(error)
    errors.push(error.message)
  })
  await page.goto(server.resolvedUrls.local[0])
  await page.locator('#dock [data-id=settings]').click()
  await page.locator('[data-window=settings] [data-action=upload]').click()
  await page.locator('dialog.file-dialog').waitFor()
  await page.keyboard.press('Escape')
  const editors = page.locator('[data-app=editor]')
  const count = await editors.count()
  await page.locator('#dock [data-id=editor]').click({ button: 'right' })
  await page.locator('#menu').getByText('Новое окно').click()
  await editors.nth(count).waitFor()
  assert.deepEqual(errors, [])
  console.log('✓ Vite dev · Settings → Explorer, Dock → Desktop → Editor')
} finally {
  await browser?.close()
  await server.close()
}
