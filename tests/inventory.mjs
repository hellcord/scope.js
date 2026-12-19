import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { dropData } from './drop.mjs'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { zipSync } from 'fflate'
import assert from 'node:assert/strict'
const dir = 'docs/examples/inventory.app/'
const zip = zipSync(
  Object.fromEntries(
    readdirSync(dir)
      .filter((file) => !file.startsWith('.'))
      .map((file) => [file, readFileSync(dir + file)]),
  ),
)
const server = await preview({ preview: { host: '127.0.0.1', port: 4469 } })
const b = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
const p = await b.newPage({ reducedMotion: 'reduce' })
p.setDefaultTimeout(11000)
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
try {
  await p.goto(server.resolvedUrls.local[0])
  await p.locator('#startup').waitFor({ state: 'detached' })
  await p.waitForFunction(() => navigator.serviceWorker.controller)
  await p.context().setOffline(true)
  await dropData(p, '#stage', 'inventory.app.zip', zip, 'application/zip')
  await p.waitForFunction(() => scope.fs.read('inventory.app/main.ts'))
  await p.evaluate(async () => {
    await scope.packages.install('inventory.app/')
    await scope.open('inventory')
  })
  const view = p.frameLocator('[data-window=inventory] iframe')
  await view.getByText('Прочитать из Linux', { exact: true }).click()
  const count = readdirSync('apps').filter((name) => name.endsWith('.app')).length
  await view.getByText('Найдено · ' + count, { exact: true }).waitFor()
  await view.getByRole('switch').check()
  const editor = view.getByRole('button', { name: /Editor/ })
  await editor.click()
  const second = p.frameLocator('[data-window="inventory:2"] iframe')
  assert.match(await second.locator('pre').textContent(), /editor\.ts/)
  await p.locator('[data-window="inventory:2"] [data-action=close]').click()
  await view.getByRole('switch').uncheck()
  await view.getByRole('combobox').selectOption('/home/user/apps')
  await view.getByRole('button', { name: /Каталог приложений/ }).waitFor()
  assert.deepEqual(errors, [])
  if (process.env.EXAMPLE_DIR) writeFileSync(process.env.EXAMPLE_DIR + '/inventory.app.zip', zip)
  console.log(
    '✓ Inventory · offline archive, installation, Node, both roots, commands and isolated details',
  )
} catch (error) {
  console.error(errors, await p.locator('#toast').textContent())
  throw error
} finally {
  await b.close()
  await server.close()
}
