import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { answer } from './dialogs.mjs'

const server = await preview({ preview: { host: '127.0.0.1', port: 4283 } })
let context
try {
  context = await chromium.launchPersistentContext('', {
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
    viewport: { width: 1380, height: 840 },
  })
  const page = context.pages()[0]
  page.setDefaultTimeout(25000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => window.scope)
  const archive = 'https://registry.npmjs.org/is-number/-/is-number-7.0.0.tgz'
  await page.click('[data-id=browser]')
  await page.locator('#bar').getByText('Файл', { exact: true }).click()
  await page.locator('#menu').getByText('Загрузить по ссылке…').click()
  await answer(page, 'file:///tmp/x')
  await page.locator('dialog [role=alert]').getByText(/HTTP/).waitFor()
  await answer(page, archive)
  const path = '/home/user/Downloads/is-number-7.0.0'
  await page.locator('[data-entry="' + path + '.tgz"]').waitFor()
  await page.locator('#bar').getByText('Файл', { exact: true }).click()
  await page.locator('#menu').getByText('Загрузить по ссылке…', { exact: true }).click()
  await answer(page, archive)
  await page.locator('[data-entry="' + path + '-2.tgz"]').waitFor()
  const check = await page.evaluate(async (path) => {
    const a = await scope.disk.readFile(path + '.tgz')
    const b = await scope.disk.readFile(path + '-2.tgz')
    return [a[0], a[1], a.length > 0 && a.length === b.length && a.every((v, i) => v === b[i])]
  }, path)
  assert.deepEqual(check, [31, 139, true])
  console.log('✓ Загрузка архива через браузер и «Файлы» без перезаписи')
  await page.evaluate(async () => {
    scope.fs.write('data.txt', 'Hello')
    scope.fs.write('page.html', '<a href="data.txt" download="sample.txt">Save</a>')
    await scope.open('browser', 'fs:///page.html')
  })
  await page.frameLocator('.guest iframe:visible').getByText('Save').click()
  await page.locator('dialog[open] [type=submit]').click()
  await page.locator('[data-entry="/home/user/Downloads/sample.txt"]').waitFor()
  assert.equal(
    await page.evaluate(() => scope.disk.readFile('/home/user/Downloads/sample.txt', 'utf8')),
    'Hello',
  )
  console.log('✓ Локальная ссылка download сохраняет копию в «Загрузки»')
  await page.evaluate(async () => {
    scope.fs.write(
      'demo/check.cjs',
      `
      const fs=require('node:fs')
      fs.writeFileSync('executed.txt','ran')
      const number=require('is-number')
      fetch(new URL('is-number/7.0.0',process.env.npm_config_registry || 'https://registry.npmjs.org/')).then(r=>r.json()).then(data=>console.log('package='+data.name+'@'+data.version+':'+number(42)))
    `,
    )
    await scope.open('editor', 'demo/check.cjs')
  })
  await page.locator('.editor .tabs .selected').waitFor()
  assert.equal(await page.locator('[data-app=terminal]').count(), 0)
  assert.equal(await page.evaluate(() => scope.fs.read('executed.txt')), undefined)
  console.log('✓ Редактор открыт без запуска файла')
  await page.click('[data-id=terminal]')
  const bash = page.locator('.tty.bash')
  await bash.locator('.xterm-rows').getByText(/❯/).first().waitFor()
  await bash.locator('textarea').focus()
  await page.keyboard.type(
    'cd demo && npm init -y >/dev/null && npm install is-number@7.0.0 && scope get https://registry.npmjs.org/is-number/7.0.0 meta.json && bash --norc -c "scope get https://registry.npmjs.org/is-number/7.0.0 meta.json" && cmp meta.json meta.json.1 && echo installed-$((6*7))',
  )
  await page.keyboard.press('Enter')
  await bash.getByText('installed-42', { exact: true }).first().waitFor({ timeout: 150000 })
  await page.waitForFunction(() => scope.fs.read('demo/meta.json')?.includes('is-number'))
  console.log('✓ npm install и загрузка через scope get в Linux')
  await bash.locator('textarea').focus()
  await page.keyboard.type(
    `cd .. && mkdir bun-demo && cd bun-demo && bun add is-number@7.0.0 && bun -e "console.log('bun-result-'+require('is-number')(42))"`,
  )
  await page.keyboard.press('Enter')
  await bash
    .locator('.xterm-rows')
    .getByText('bun-result-true', { exact: true })
    .first()
    .waitFor({ timeout: 40000 })
  console.log('✓ bun add и импорт в отдельном каталоге')
  await page.evaluate(() => {
    scope.focus('editor')
  })
  await page.locator('.editor .tabs .selected').press('F5')
  await page
    .locator('.terminal.focused .tty.bash')
    .getByText(/package=is-number@7.0.0:true/)
    .first()
    .waitFor({ timeout: 100000 })
  assert.deepEqual(errors, [])
  console.log('✓ require установленного пакета и fetch из Node.js')
} catch (error) {
  const page = context?.pages()[0]
  if (page)
    console.error(
      await page.evaluate(() =>
        [...document.querySelectorAll('dialog,.tty,#toast')].map((e) => e.innerText.slice(-450)),
      ),
    )
  throw error
} finally {
  await context?.close()
  await server.close()
}
