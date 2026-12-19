import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'

const server = await preview({ preview: { host: '127.0.0.1', port: 4332 } })
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' })
page.setDefaultTimeout(12000)
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
const frame = (key) => page.frameLocator('[data-window="' + key + '"] iframe')
const close = (key) =>
  page
    .locator('[data-window="' + key + '"] [data-action=close]')
    .first()
    .click()
try {
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => window.scope)
  await page.evaluate(() => scope.open('notes'))
  const notes = frame('notes')
  await notes.locator('textarea').fill('Два слова')
  await notes.getByRole('button').click()
  const stats = frame('notes:2')
  await stats.getByText('2', { exact: true }).waitFor()
  await page.evaluate(() => scope.open('settings'))
  const theme = page.locator('.settings input[name=light]')
  for (const light of [true, false]) {
    await theme.setChecked(light)
    for (const view of [notes, stats])
      await view.locator('html[data-scope-theme="' + (light ? 'light' : 'dark') + '"]').waitFor()
  }
  await close('settings')
  await page.evaluate(() => scope.focus('notes'))
  await notes.locator('textarea').fill('Уже три слова')
  await stats.getByText('3', { exact: true }).waitFor()
  await notes.getByRole('button').click()
  await close('notes:2')
  await notes.getByRole('button').click()
  await stats.getByText('3', { exact: true }).waitFor()
  await page.evaluate(() => scope.focus('notes'))
  await close('notes')
  await page.locator('[data-app=notes]').first().waitFor({ state: 'detached' })
  console.log('✓ Notes · JSX, обмен между окнами и повторное открытие')
  await page.evaluate(() => scope.open('files'))
  await page.click('.files [data-action=apps]')
  await page.locator('#bar').getByText('Файл', { exact: true }).click()
  await page.locator('#menu').getByText('Пример с Linux', { exact: true }).click()
  const tab = page.locator('.editor .tabs .selected')
  await page.locator('.editor .tabs .selected[data-path="apps/runtimeinfo.app/main.js"]').waitFor()
  await tab.press('F5')
  const panel = frame('draft_runtimeinfo')
  const output = frame('draft_runtimeinfo:2')
  const kernel = panel.getByText('Ядро Linux')
  await kernel.waitFor()
  assert.equal(await kernel.evaluate(() => typeof scopeApp.linux.execAsync), 'function')
  await kernel.click()
  await output
    .locator('pre')
    .getByText(/^Linux /)
    .waitFor()
  const bounds = await page.evaluate(() =>
    scope
      .windows()
      .filter((w) => w.id === 'draft_runtimeinfo')
      .map((w) => w.rect),
  )
  assert.ok(bounds[0].x + bounds[0].w <= bounds[1].x)
  await page.evaluate(() => scope.focus('draft_runtimeinfo'))
  await panel.getByText('Node.js').click()
  await output
    .locator('pre')
    .getByText(/^v\d+\./)
    .waitFor()
  assert.equal(await page.locator('[data-app=draft_runtimeinfo]').count(), 2)
  await page.evaluate(() => scope.focus('draft_runtimeinfo'))
  await close('draft_runtimeinfo')
  assert.ok(await output.locator('pre').isVisible())
  await close('draft_runtimeinfo:2')
  assert.equal(await page.locator('iframe[title$=" · main"]').count(), 0)
  console.log('✓ .app · F5, Linux, обновление вывода, закрытие первого окна')
  await page.evaluate(async () => {
    scope.fs.write(
      'apps/runtimeinfo.app/manifest.json',
      JSON.stringify({ id: 'limited', title: 'Пример', main: 'main.js' }),
    )
    await scope.packages.install('apps/runtimeinfo.app/')
    await scope.open('limited')
  })
  await frame('limited').getByText('Ядро Linux').click()
  await frame('limited:2')
    .locator('pre')
    .getByText(/^Linux /)
    .waitFor()
  assert.equal(await page.locator('dialog[open]').count(), 0)
  await page.evaluate(() => scope.kill('limited'))
  await page.evaluate(async () => {
    const dir = 'apps/pair.app/'
    scope.fs.write(dir + 'manifest.json', JSON.stringify({ id: 'pair', title: 'Пара', main: 'main.js' }))
    scope.fs.write(
      dir + 'main.js',
      `
      const {BrowserWindow,ipcMain,app}=scopeApp
      const first=new BrowserWindow({title:'Документ'})
      const second=new BrowserWindow({title:'Панель'})
      ipcMain.handle('list',({sender})=>[sender.id,BrowserWindow.getAllWindows().length])
      ipcMain.handle('quit',()=>app.quit())
      await first.loadFile('./view.js')
      await second.loadFile('view.js')
      await second.setTitle('Инструменты')`,
    )
    scope.fs.write(
      dir + 'view.js',
      `
      const button=document.createElement('button')
      button.textContent=(await scopeApp.ipcRenderer.invoke('list')).join('/')
      button.onclick=()=>scopeApp.ipcRenderer.invoke('quit')
      document.body.append(button)`,
    )
    await scope.packages.install(dir)
    await scope.open('pair')
  })
  for (let i = 0; i < 2; i++) {
    if (i) await page.reload()
    await frame('pair').getByText('1/2').waitFor()
    await frame('pair:2').getByText('2/2').waitFor()
    await page.locator('[data-window="pair:2"] .titlebar strong').getByText('Инструменты').waitFor()
    assert.equal(await page.locator('[data-app=pair]').count(), 2)
  }
  await frame('pair:2').getByRole('button').click()
  await page.locator('[data-app=pair]').first().waitFor({ state: 'detached' })
  assert.equal(await page.locator('iframe[title$=" · main"]').count(), 0)
  console.log('✓ Два окна после перезагрузки, отправитель IPC, смена заголовка и app.quit')
  assert.deepEqual(errors, [])
  console.log('✓ Linux без разрешений манифеста и диалогов')
} catch (e) {
  console.log(errors, await page.locator('.packaged,#toast,dialog').allInnerTexts())
  for (const child of page.frames().slice(1))
    console.log(
      child.url().slice(0, 40),
      await child.evaluate(() => document.body?.innerText.slice(0, 200)).catch(() => null),
    )
  throw e
} finally {
  await browser.close()
  await server.close()
}
