import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'

const server = await preview({ preview: { host: '127.0.0.1', port: 4358 } })
let browser
try {
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(12000)
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => window.scope)
  await page.evaluate(async () => {
    scope.fs.write('popup.js', ['Bun.serve({})', ...Array(50).fill(''), 'document.body'].join('\n'))
    await scope.open('editor', 'popup.js')
  })
  const code = page.locator('.window.editor .monaco-editor').first()
  const line = code.locator('.view-line')
  const hover = code.locator('.monaco-hover:visible').first()
  const suggest = code.locator('.suggest-widget.visible').first()
  async function check(widget) {
    await widget.waitFor()
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    const area = await code.boundingBox()
    const box = await widget.boundingBox()
    assert.ok(area && box)
    assert.ok(
      box.y >= area.y - 1 &&
        box.x >= area.x - 1 &&
        box.y + box.height <= area.y + area.height + 1 &&
        box.x + box.width <= area.x + area.width + 1,
      JSON.stringify({ area, box }),
    )
    await page.keyboard.press('Escape')
    await page.mouse.move(0, 0)
  }
  for (const viewport of [
    { width: 1360, height: 900 },
    { width: 375, height: 550 },
  ]) {
    await page.setViewportSize(viewport)
    await code.locator('textarea.inputarea').focus()
    await code.hover()
    await page.keyboard.press('Control+Home')
    await line.filter({ hasText: 'Bun.serve' }).hover({ position: { x: 10, y: 9 } })
    await check(hover)
    await code.hover()
    for (let n = 0; n < 30; n++) await page.mouse.wheel(0, 4000)
    await line
      .filter({ hasText: 'document.body' })
      .last()
      .hover({ position: { x: 12, y: 10 } })
    await check(hover)
    await line.filter({ hasText: 'document.body' }).last().click()
    await page.keyboard.press('Home')
    await page.keyboard.press('Control+Space')
    await suggest.locator('.monaco-list-row').first().waitFor()
    await check(suggest)
    await code.hover()
    for (let n = 0; n < 30; n++) await page.mouse.wheel(0, -4000)
    console.log('✓ Monaco · первая и последняя строки, подсказки и автодополнение', viewport.width)
  }
} finally {
  await browser?.close()
  await server.close()
}
