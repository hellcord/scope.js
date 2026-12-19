import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'

const server = await preview({ preview: { host: '127.0.0.1', port: 4384 } })
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
const page = await browser.newPage({ viewport: { width: 1344, height: 810 }, reducedMotion: 'reduce' })
page.setDefaultTimeout(7500)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const files = page.locator('.files.focused')
const row = (name) => files.locator('[data-entry$="/' + name + '"]')
const menu = (name) => page.locator('#menu').getByText(name, { exact: true }).click()
async function view(name) {
  await page.locator('#bar').getByText('Вид', { exact: true }).click()
  await menu(name)
}
const message = page.locator('#toast')
async function blocked(activate, detail) {
  const count = await page.locator('[data-window]').count()
  const before = await page
    .locator('.files input[aria-label="Путь"]')
    .evaluateAll((nodes) => nodes.map((el) => el.value))
  await page.evaluate(() => (document.querySelector('#toast').hidden = true))
  await activate()
  await message.waitFor()
  assert.match(await message.innerText(), /У программы нет точки входа/)
  assert.match(await message.innerText(), detail)
  assert.equal(await page.locator('[data-window]').count(), count)
  assert.deepEqual(
    await page
      .locator('.files input[aria-label="Путь"]')
      .evaluateAll((nodes) => nodes.map((el) => el.value)),
    before,
  )
}
try {
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => window.scope)
  await page.evaluate(async () => {
    for (const w of scope.windows()) scope.close(w.key)
    const dir = 'Desktop/blank.app/'
    scope.fs.write(
      dir + 'manifest.json',
      JSON.stringify({ id: 'blank', title: 'Без запуска', icon: 'notes' }),
    )
    scope.fs.write(dir + 'index.html', '<h1>Только явно</h1>')
    scope.fs.write(dir + 'main.js', 'throw Error("unexpected execution")')
    scope.fs.write('Desktop/alias.scope-link', JSON.stringify({ folder: dir }))
    scope.fs.write(
      'Desktop/lost.app/manifest.json',
      JSON.stringify({ id: 'lost', title: 'Файл удалён', main: 'missing.js' }),
    )
    scope.fs.write('Desktop/raw.app/index.html', '<h1>Не запускать</h1>')
    scope.fs.write('Desktop/.secret', 'hidden')
    scope.fs.write('Desktop/.folder/nested.txt', 'hidden')
  })
  const shortcut = (name) => page.locator('.shortcut[data-entry$="/' + name + '"]')
  await blocked(() => shortcut('blank.app').dblclick(), /main/)
  await blocked(() => shortcut('alias.scope-link').dblclick(), /main/)
  await page.evaluate(() => scope.open('files', 'Desktop'))
  await row('blank.app').getByText('Без запуска', { exact: true }).waitFor()
  await blocked(() => row('blank.app').dblclick(), /main/)
  await blocked(() => row('lost.app').dblclick(), /missing.js/)
  await blocked(() => row('raw.app').dblclick(), /manifest.json/)
  assert.equal(await files.getByLabel('Путь').inputValue(), '/home/user/Desktop')
  await assert.rejects(
    page.evaluate(() => scope.packages.install('Desktop/blank.app/')),
    /нет точки входа/,
  )
  await row('blank.app').click({ button: 'right' })
  await blocked(() => menu('Запустить'), /main/)
  await row('blank.app').click({ button: 'right' })
  await menu('Показать содержимое')
  await row('main.js').dblclick()
  const tab = page.locator('.editor .tabs .selected[data-path="Desktop/blank.app/main.js"]')
  await tab.waitFor()
  await blocked(() => tab.press('F5'), /main/)
  await page.evaluate(() => {
    const path = 'Desktop/blank.app/manifest.json'
    scope.fs.write(path, JSON.stringify({ ...JSON.parse(scope.fs.read(path)), entry: 'index.html' }))
    scope.focus('files')
  })
  await page.keyboard.press('Alt+ArrowUp')
  await row('blank.app').dblclick()
  await page.frameLocator('[data-app=draft_blank] iframe').getByText('Только явно').waitFor()
  await page.evaluate(() => {
    scope.close('draft_blank')
    scope.focus('files')
  })
  console.log('✓ Пакеты без точки входа, ярлыки, меню, F5 и явный HTML')
  assert.equal(await row('.secret').count(), 0)
  const search = files.getByRole('searchbox')
  await search.fill('nested')
  await files.getByText('Ничего не найдено').waitFor()
  await page.keyboard.press('Control+h')
  await row('nested.txt').waitFor()
  await search.press('Escape')
  await row('.secret').waitFor()
  await files.locator('[data-action=apps]').click()
  await row('desktop.app').waitFor()
  assert.equal(await files.locator('.volume-row button:not(:first-child), .app-tools').count(), 0)
  await blocked(() => row('desktop.app').dblclick(), /самостоятельного/)
  await blocked(() => row('dialogs.app').dblclick(), /самостоятельного/)
  await view('Значки')
  await files.locator('.icons').waitFor()
  await row('editor.app').click()
  await page.keyboard.press('ArrowRight')
  assert.equal(await row('files.app').locator('button').getAttribute('aria-pressed'), 'true')
  await page.keyboard.press('Shift+F10')
  await menu('Показать содержимое')
  await row('manifest.json').waitFor()
  await view('Список')
  assert.equal(await files.locator('.icons').count(), 0)
  await row('manifest.json').click()
  await page.keyboard.type('volumes')
  assert.equal(await search.inputValue(), 'volumes')
  assert.equal(await files.locator('[data-entry]').count(), 1)
  await search.press('Escape')
  await files.locator('[data-action=disk]').click()
  await row('Documents').click({ button: 'middle' })
  await page.locator('[data-window="files:2"] .volume input[aria-label="Путь"]').waitFor()
  assert.equal(await files.getByLabel('Путь').inputValue(), '/home/user/Documents')
  await page.evaluate(() => scope.close('files:2'))
  await page.setViewportSize({ width: 360, height: 720 })
  await search.press('Escape')
  assert.ok(await files.locator('.volume').evaluate((el) => el.scrollWidth <= el.clientWidth))
  assert.deepEqual(errors, [])
  console.log('✓ Список и значки, скрытые файлы, навигация, Shift+F10, поиск и узкое окно')
} catch (error) {
  console.error(
    errors,
    await page
      .locator('#toast,.files .list,#menu:not([hidden])')
      .allInnerTexts()
      .then((rows) => rows.map((row) => row.slice(-260))),
  )
  throw error
} finally {
  await browser.close()
  await server.close()
}
