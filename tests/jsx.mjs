import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'

const server = await preview({ preview: { host: '127.0.0.1', port: 4392 } })
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
const page = await browser.newPage({ reducedMotion: 'reduce' })
page.setDefaultTimeout(9000)
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
const editor = page.locator('.editor .tabs .selected')
const frame = (id) => page.frameLocator('[data-window="' + id + '"] iframe')
try {
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => window.scope && navigator.serviceWorker.controller)
  await page.context().setOffline(true)
  await page.evaluate(async () => {
    await scope.disk.copy('/apps/timer.app', '/home/user/timer.app')
    const file = 'timer.app/renderer.tsx'
    scope.fs.write(file, scope.fs.read(file).replace('Секундомер', 'Хронометр'))
    await scope.open('editor', file)
  })
  await editor.press('F5')
  const timer = frame('draft_timer')
  await timer.getByText('Хронометр').click()
  await timer.getByText('Старт').click()
  await timer.getByText('Отсечка').click()
  await timer.locator('li').waitFor()
  assert.equal(await timer.locator('body').evaluate(() => window.origin), 'null')
  console.log('✓ Offline edited Timer JSX runs in an opaque iframe')
  await page.evaluate(async () => {
    scope.close('draft_timer')
    const dir = 'testjsx.app/'
    scope.fs.write(
      dir + 'manifest.json',
      JSON.stringify({ id: 'testjsx', title: 'JSX', main: 'main.js' }),
    )
    scope.fs.write(dir + 'main.js', "await new scopeApp.BrowserWindow().loadFile('panel.jsx')")
    scope.fs.write(
      dir + 'panel.jsx',
      "import {render} from 'preact';import {Counter} from './ui/Counter.jsx';import './index.css';render(<Counter/>,document.body)",
    )
    scope.fs.write(dir + 'index.css', 'button { color: rgb(20, 40, 60) }')
    scope.fs.write(
      dir + 'ui/Counter.jsx',
      "import {useState} from 'preact/hooks'; export function Counter(){const [n,set] = useState(0);return <button onClick={()=>set(n+1)}>Clicks {n}</button>}",
    )
    await scope.open('editor', dir + 'ui/Counter.jsx')
  })
  await editor.press('F5')
  const button = frame('draft_testjsx').getByRole('button')
  await button.click()
  assert.equal(await button.textContent(), 'Clicks 1')
  assert.equal(await button.evaluate((el) => getComputedStyle(el).color), 'rgb(20, 40, 60)')
  await page.evaluate(() => {
    scope.close('draft_testjsx')
    scope.fs.write('testjsx.app/ui/Counter.jsx', 'export function Counter(){return <button>}')
    scope.focus('editor')
  })
  await editor.press('F5')
  await page
    .locator('[data-window=draft_testjsx] .body')
    .getByText(/Counter\.jsx/)
    .waitFor()
  await page.evaluate(() => {
    scope.fs.write('testjsx.app/ui/Counter.jsx', 'export const Counter=()=> <button>Fixed</button>')
    scope.focus('editor')
  })
  await editor.press('F5')
  await frame('draft_testjsx').getByText('Fixed').waitFor()
  // The deliberately malformed module rejects main's top-level await.
  assert.equal(errors.length, 1)
  assert.match(errors[0], /ui\/Counter\.jsx.*\(1:\d+\)/)
  console.log('✓ JSX imports, CSS, hooks, compile errors and F5 after repair')
} catch (error) {
  console.error(
    errors,
    await page.locator('#toast').textContent(),
    await page.locator('[data-window^=draft_] .body').allTextContents(),
  )
  throw error
} finally {
  await browser.close()
  await server.close()
}
