import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'

const server = await preview({
  build: { outDir: process.env.TEST_DIST || 'dist' },
  preview: { host: '127.0.0.1', port: 4312 },
})
let browser
try {
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  const page = await browser.newPage({ viewport: { width: 320, height: 620 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.goto(server.resolvedUrls.local[0])
  await page.locator('#startup').waitFor({ state: 'hidden' })
  await page.evaluate(async () => {
    await scope.open('browser', 'fs:///index.html')
  })
  const guest = page.frameLocator('.guest iframe:visible')
  const address = page.getByRole('textbox', { name: 'Адрес', exact: true })
  const focused = (locator) => locator.evaluate((el) => document.activeElement === el)
  const go = async (value) => {
    await address.fill(value)
    await address.press('Enter')
  }
  const collect = guest.locator('#collect')
  await collect.click()
  await collect.press('F12')
  await page.locator('.inspector-frame').waitFor()
  await page.click('[data-action=dockTools]')
  await address.press('ControlOrMeta+f')
  const search = page.getByRole('searchbox', { name: 'Найти на странице' })
  await search.fill('NonexistentTerm')
  await page.locator('.page-search small').getByText('Не найдено').waitFor()
  await page.locator('.devtools-status').waitFor({ state: 'hidden' })
  assert.ok(await focused(search))
  assert.ok(
    await search.evaluate(
      (el) => el.clientWidth >= 80 && el.parentElement.scrollWidth <= el.parentElement.clientWidth,
    ),
  )
  await search.press('Escape')
  assert.ok(await focused(page.locator('.guest iframe')))
  const split = page.getByRole('separator', { name: 'Размер DevTools' })
  assert.equal(await split.getAttribute('aria-orientation'), 'vertical')
  const before = await split.boundingBox()
  await split.press('ArrowLeft')
  assert.ok((await split.boundingBox()).x < before.x - 10)
  assert.equal(await split.getAttribute('aria-valuenow'), '70')
  await split.press('F12')
  await page.locator('.devtools').waitFor({ state: 'hidden' })
  await go('https://[')
  await page.locator('#toast').getByText('Проверьте адрес').waitFor()
  assert.ok(await focused(address))
  await address.press('Escape')
  assert.equal(await address.inputValue(), 'fs:///index.html')
  await go('fs:///missing-file.txt')
  await guest.getByText(/404/).waitFor()
  // Navigation replaces the guest. Keep keyup independent of the old frame.
  await guest.locator('body').focus()
  await page.keyboard.press('Alt+ArrowLeft')
  await collect.waitFor()
  await collect.focus()
  await page.keyboard.press('Alt+ArrowRight')
  await guest.getByText(/404/).waitFor()
  await address.press('Alt+KeyT')
  assert.equal(await address.inputValue(), '')
  await address.press('Alt+KeyW')
  assert.equal(await address.inputValue(), 'fs:///missing-file.txt')
  const tabs = page.locator('.window.browser i[title="Закрыть вкладку"]')
  if ((await tabs.count()) === 2) await tabs.first().click()
  assert.equal(await tabs.count(), 1)
  const original = await address.elementHandle()
  await tabs.click({ button: 'right' })
  await page.getByText('Перенести вкладку в новое окно', { exact: true }).click()
  await original.waitForElementState('hidden')
  assert.equal(await tabs.count(), 1)
  assert.equal(await address.inputValue(), 'fs:///missing-file.txt')
  await address.press('Alt+KeyW')
  await address.waitFor({ state: 'detached' })
  await page.evaluate(() => scope.open('browser'))
  await address.waitFor()
  assert.equal(await address.inputValue(), '')
  await tabs.click()
  await address.waitFor({ state: 'detached' })
  console.log('✓ Browser 320px, поиск с DevTools, фокус, ошибки адреса, история, вкладки')

  await page.evaluate(async () => {
    await scope.open('terminal')
  })
  const terminal = page.locator('.window.terminal')
  const bash = terminal.getByLabel('Ввод Bash')
  await bash.waitFor()
  assert.equal(await terminal.locator('.xterm').count(), 1)
  assert.ok(await focused(bash))
  await page.keyboard.type('echo $((6*7))')
  await page.keyboard.press('Enter')
  await terminal.locator('.bash .xterm-rows').getByText('42', { exact: true }).first().waitFor()
  await page.keyboard.type('echo keep-$((7*7))')
  await page.evaluate(async () => {
    scope.fs.write('ux-loop.cjs', 'console.log(123456);setInterval(() => {}, 1000)')
    await scope.open('editor', 'ux-loop.cjs')
  })
  await page.locator('.editor .tabs .selected').press('F5')
  const run = page.locator('.window.terminal.focused')
  await run.locator('.xterm-rows').getByText('123456', { exact: true }).waitFor()
  assert.ok(await run.locator('.titlebar').evaluate((el) => el.scrollWidth <= el.clientWidth))
  assert.ok(await focused(run.getByLabel('Ввод Bash')))
  await page.keyboard.press('Control+c')
  await page.waitForFunction(() =>
    /❯\s*$/.test(document.querySelector('.terminal.focused .tty').innerText),
  )
  await page.evaluate(async () => {
    const path = "it's $ a!.cjs"
    scope.fs.write(path, 'console.log(654321)')
    await scope.open('editor', path)
  })
  await page.locator('.editor .tabs .selected').press('F5')
  await run.locator('.xterm-rows').getByText('654321', { exact: true }).waitFor()
  assert.equal(await terminal.count(), 2)
  await page.keyboard.type('echo stopped-$((7*7))')
  await page.keyboard.press('Enter')
  await run.getByText('stopped-49', { exact: true }).waitFor()
  await page.evaluate(() => scope.focus('terminal'))
  await page.keyboard.press('Enter')
  await terminal.first().getByText('keep-49', { exact: true }).waitFor()
  assert.deepEqual(errors, [])
  console.log('✓ Terminal 320px, клавиатура Bash и Node.js, команда, запуск и остановка скрипта')
} catch (error) {
  const page = browser?.contexts()[0]?.pages()[0]
  if (page) console.error(await page.locator('.tty,#toast,.connecting').allInnerTexts())
  throw error
} finally {
  await browser?.close()
  await server.close()
}
