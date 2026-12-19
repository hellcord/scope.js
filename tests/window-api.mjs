import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'
const server = await preview({ preview: { host: '127.0.0.1', port: 4426 } })
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
const page = await browser.newPage({ reducedMotion: 'reduce' })
page.setDefaultTimeout(7500)
const errors = []
const disposed = []
page.on('pageerror', (error) => errors.push(error.message))
page.on('console', (message) => {
  if (message.text().startsWith('disposed:')) disposed.push(message.text())
})
const app = page.locator('[data-window=draft_component]')
const frame = page.frameLocator('[data-window=draft_component] iframe')
try {
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => window.scope && navigator.serviceWorker.controller)
  await page.evaluate(async () => {
    const data = await (await fetch('/media/0.mp3')).arrayBuffer()
    await scope.disk.writeFile('/home/user/song.mp3', new Uint8Array(data))
  })
  await page.context().setOffline(true)
  await page.evaluate(async () => {
    const dir = 'component.app/'
    scope.fs.write(
      dir + 'manifest.json',
      JSON.stringify({
        id: 'component',
        title: 'Component',
        main: 'main.js',
        api: 'api.ts',
        expose: ['list'],
        menu: { Файл: { 'Доставить команду': 'probe' } },
      }),
    )
    scope.fs.write(dir + 'api.ts', 'export function list(){return ["fake"]}')
    scope.fs.write('pick-me.md', 'Hello')
    scope.fs.write('skip-me.txt', 'Hello')
    scope.fs.write(
      dir + 'main.js',
      `
      import {list} from 'app:dock'
      if (!(await list()).includes('files')) throw Error('Wrong dock provider')
      import {Window, ipcMain} from '@scope/main'
      if(globalThis.Window === Window) throw Error('Name collision')
      const first=new Window({title:'Контакты',width:430,height:330})
      ipcMain.handle('name',({sender},name)=>sender.id+' · '+name)
      ipcMain.handle('missing',({sender})=>sender.loadFile('missing.jsx'))
      ipcMain.handle('replace',({sender})=>sender.loadFile('view.jsx',{title:'B'}))
      await first.loadFile('view.jsx',{title:'A'})
    `,
    )
    scope.fs.write(
      dir + 'view.jsx',
      `
      import {openFile} from 'app:files'
      import {ask} from 'app:dialogs'
      import {pin,unpin,list} from 'app:dock'
      import {open} from 'app:editor'
      import {notify} from 'app:panel'
      import {play,pause} from 'app:music'
      globalThis.providers={openFile,ask,pin,unpin,list,open,notify,play,pause}
      import {Button,Field,Stack} from '@scope/ui'
      import {ipcRenderer} from '@scope/renderer'
      import {useLayoutEffect,useState} from 'preact/hooks'
      export default function View({params,signal}) {
        const [name,setName]=useState('')
        const [reply,setReply]=useState('')
        useLayoutEffect(()=>scopeApp.onCommand(setReply),[])
        useLayoutEffect(()=>()=>console.log('disposed:'+params.title+':'+signal.aborted),[])
        return <Stack gap={18} style={{'--scope-accent':'rgb(22, 33, 44)'}}>
          <h1>{params.title}</h1>
          <Field label="Имя" value={name} onInput={e=>setName(e.currentTarget.value)}/>
          <Button variant="primary" onClick={async()=>setReply(await ipcRenderer.invoke('name',name))}>Проверить</Button>
          <output>{reply}</output>
          <Button onClick={()=>ipcRenderer.invoke('replace')}>Далее</Button>
        </Stack>
      }
    `,
    )
    await scope.open('editor', dir + 'view.jsx')
  })
  await page.locator('.editor .tabs .selected').press('F5')
  await frame.getByLabel('Имя').fill('Анна')
  const body = frame.locator('body')
  assert.deepEqual(
    await body.evaluate(async () => {
      const { list, pin, unpin } = providers
      const before = await list()
      await pin('timer')
      await pin('timer')
      const count = (await list()).filter((id) => id === 'timer').length
      await unpin('timer')
      return [count, JSON.stringify(before) === JSON.stringify(await list())]
    }),
    [1, true],
  )
  await assert.rejects(
    body.evaluate(() => scopeApp.invokeApp('app:dock', 'changePins', [[]])),
    /недоступен/,
  )
  await assert.rejects(
    body.evaluate(() => scopeApp.invokeApp('app:component', 'list', [])),
    /недоступен/,
  )
  await assert.rejects(
    body.evaluate(() => providers.pin('missing')),
    /недоступно/,
  )
  await body.evaluate(() => providers.notify('Проверка'))
  assert.equal(await page.locator('#toast').textContent(), 'Component · Просмотр · Проверка')
  await body.evaluate(() => providers.open('/home/user/pick-me.md'))
  await page.locator('.editor .tabs .selected').filter({ hasText: 'pick-me.md' }).waitFor()
  assert.equal(await body.evaluate(() => providers.ask('В фоне')), null)
  await body.evaluate(() => providers.play('/home/user/song.mp3'))
  const audio = page.locator('.music audio')
  assert.equal(await audio.evaluate((el) => el.paused), false)
  await body.evaluate(() => providers.pause())
  assert.equal(await audio.evaluate((el) => el.paused), true)
  await body.evaluate(() => providers.play())
  assert.equal(await audio.evaluate((el) => el.paused), false)
  await body.evaluate(() => providers.pause())
  await page.evaluate(() => scope.focus('draft_component'))
  for (const [provider, method] of [
    ['app:files', 'downloadFile'],
    ['app:desktop', 'commands'],
    ['app:settings', 'apply'],
  ]) {
    await assert.rejects(
      body.evaluate((_, [id, name]) => scopeApp.invokeApp(id, name, []), [provider, method]),
      /недоступен/,
    )
  }
  const picking = body.evaluate(() => providers.openFile({ extensions: ['md'] }))
  const picker = page.locator('dialog.file-dialog')
  await picker.waitFor()
  assert.match(await picker.locator('h2').textContent(), /Component/)
  assert.equal(await picker.locator('[data-name="skip-me.txt"]').count(), 0)
  await picker.locator('[data-name="pick-me.md"]').dblclick()
  assert.equal(await picking, '/home/user/pick-me.md')
  const asking = body.evaluate(() => providers.ask('Название'))
  await page.locator('dialog.scope-dialog').waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await asking, null)
  await assert.rejects(
    body.evaluate(() => scopeApp.ipcRenderer.invoke('missing')),
    /Не найден файл окна/,
  )
  await page.locator('#bar').getByText('Файл', { exact: true }).click()
  await page.locator('#menu').getByText('Доставить команду').click()
  await frame.getByText('probe', { exact: true }).waitFor()
  const button = frame.getByText('Проверить')
  assert.equal(await button.evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(22, 33, 44)')
  await button.click()
  await frame.getByText('1 · Анна').waitFor()
  await app.locator('[data-action=max]').click()
  await app.locator('[data-action=max]').click()
  await app.locator('[data-action=min]').click()
  await page.evaluate(() => scope.focus('draft_component'))
  assert.equal(await frame.getByLabel('Имя').inputValue(), 'Анна')
  assert.deepEqual(disposed, [])
  await frame.getByText('Далее').click()
  await frame.getByRole('heading', { name: 'B' }).waitFor()
  assert.equal(await frame.getByLabel('Имя').inputValue(), '')
  await body.evaluate(() => {
    void providers.openFile()
  })
  await picker.waitFor()
  await page.evaluate(() => scope.kill('draft_component'))
  await picker.waitFor({ state: 'detached' })
  await app.waitFor({ state: 'detached' })
  await page.waitForFunction(() => !scope.windows().some((w) => w.id === 'draft_component'))
  assert.deepEqual(disposed, ['disposed:A:true', 'disposed:B:true'])
  assert.deepEqual(errors, [])
  console.log('✓ Window, UI, IPC, params, stable frame and exactly one unmount on replacement and close')
} catch (error) {
  console.log(errors, disposed, await page.locator('#toast').textContent(), await app.allTextContents())
  throw error
} finally {
  await browser.close()
  await server.close()
}
