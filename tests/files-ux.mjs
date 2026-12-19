import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'
const server = await preview({ preview: { host: '127.0.0.1', port: 4397 } })

const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
const p = await browser.newPage({ viewport: { width: 375, height: 720 }, reducedMotion: 'reduce' })
p.setDefaultTimeout(9000)
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
const shot = (name) =>
  process.env.SCOPE_UX_SHOTS && p.screenshot({ path: process.env.SCOPE_UX_SHOTS + '/' + name + '.png' })
const focused = (locator) => locator.evaluate((b) => b === document.activeElement)
try {
  await p.goto(server.resolvedUrls.local[0])
  await p.waitForFunction(() => window.scope, null, { timeout: 45000 })
  await p.locator('#startup').waitFor({ state: 'detached' })

  for (const app of ['files', 'ast', 'editor']) {
    await p.evaluate((id) => scope.open(id), app)
    await p.locator('[data-window="' + app + '"]').waitFor()
    if (app === 'files') await p.locator('.volume-row').first().waitFor()

    await shot(app)
    if (app === 'files') {
      const search = p.getByRole('searchbox', { name: 'Найти файл' })
      await search.fill('nowhere-000')
      await p.getByText('Ничего не найдено', { exact: true }).first().waitFor()
      await shot('none')
      await search.press('Escape')
      await p.keyboard.press('End')

      const last = p.locator('.volume-row').last().locator('button').first()
      assert.ok(await focused(last))
      await last.press('ArrowDown')
      assert.ok(await focused(last))
      await p.keyboard.press('Home')
      assert.ok(await focused(p.locator('.volume-row button').first()))
      await search.fill('main.js')
      await search.press('ArrowDown')
      assert.ok(await focused(p.locator('.volume-row button').first()))
    }
    if (app === 'ast') {
      await p.evaluate(async () => {
        await scope.fs.write('broken.js', 'let = ;')
        await scope.openFile('broken.js', 'ast')
      })
      await p.getByText(/Перейти к строке/).waitFor()
      assert.match(await p.locator('.tree [role=alert]').innerText(), /Unexpected token/)
      await shot('syntax')
      await p.evaluate(() => scope.openFile('main.js', 'ast'))
      await p.locator('.tree summary').first().waitFor()
      await shot('parsed')
      const toggle = p.locator('.tree summary').first()
      await toggle.press('Enter')
      assert.equal(await p.locator('.tree button:visible').count(), 1)
      await toggle.press('Enter')
      assert.ok((await p.locator('.tree button:visible').count()) > 1)
      assert.equal(await p.locator('.tree summary button').count(), 0)
      for (const mode of ['json', 'tokens', 'tree']) {
        const button = p.locator('.ast-head [data-mode="' + mode + '"]')
        await button.press('Enter')
        assert.equal(await button.getAttribute('aria-pressed'), 'true')
      }
    }
  }
  await p.keyboard.press('ControlOrMeta+o')
  await p.locator('.file-dialog input').waitFor()
  await shot('dialog')
  const input = p.locator('.file-dialog input')
  await input.press('ArrowDown')
  await p.keyboard.press('End')
  assert.ok(await focused(p.locator('.fd-entries button').last()))
  await p.keyboard.press('Home')
  assert.ok(await focused(p.locator('.fd-entries button').first()))
  await input.fill('absent-file.js')
  await input.press('Enter')
  await p.locator('#fd-error:not(:empty)').waitFor()
  await shot('error')
  await input.fill('main.js')
  await input.press('Enter')
  await p.locator('.editor .tabs .selected').waitFor()
  await shot('coding')
  await p.evaluate(() => scope.openFile('broken.js', 'editor'))
  const main = p.locator('.editor .tabs [data-path="main.js"]')
  const broken = p.locator('.editor .tabs [data-path="broken.js"]')
  await broken.press('ArrowLeft')
  assert.ok(await focused(main))
  await main.press('End')
  assert.ok(await focused(broken))
  await broken.press('Home')
  await p.keyboard.press('Enter')
  await p.locator('.editor .tabs .selected[data-path="main.js"]').waitFor()
  await p.setViewportSize({ width: 1280, height: 840 })
  await shot('desktop')
  await p.keyboard.press('ControlOrMeta+o')
  await input.waitFor()
  await p.keyboard.press('ControlOrMeta+Shift+n')
  const prompt = p.locator('.scope-dialog input')
  await prompt.fill('..')
  await prompt.press('Enter')
  await p.locator('.scope-dialog [aria-invalid=true]').waitFor()
  await shot('nested')
  await p.keyboard.press('Escape')
  await prompt.waitFor({ state: 'detached' })
  assert.ok(await focused(input))
  await p.keyboard.press('Escape')
  await input.waitFor({ state: 'detached' })
  console.log('✓ Explorer, AST, Editor и диалоги — клавиатура, ошибки, 375 и 1280 px')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await server.close()
}
