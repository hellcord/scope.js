import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'

const source = {
  'manifest.json': JSON.stringify({ id: 'controls', title: 'Параметры', main: 'main.ts' }),
  'main.ts': `
    import { Window } from '@scope/main'
    const view: string = 'renderer.tsx'
    await new Window({ title: 'Параметры', width: 440, height: 610 }).loadFile(view)
  `,
  'renderer.tsx': `
    import { Checkbox, ColorPicker, NumberField, Progress, RadioGroup, Range, Select, Stack, Switch, TextArea } from '@scope/ui'
    import type { Option } from '@scope/ui'
    import { useState } from 'preact/hooks'
    const speeds: Option<number>[] = [
      { value: 1, label: 'Обычная' },
      { value: 1.5, label: 'Средняя', disabled: true },
      { value: 2, label: 'Быстрая' },
    ]
    type State = { speed:number, gain:number, count:number|null, mode:string, enabled:boolean, repeat:boolean, note:string, color:string }
    export default function Controls() {
      const [state,set] = useState<State>({speed:1,gain:0.36,count:2,mode:'Моно',enabled:false,repeat:false,note:'',color:'#112233'})
      const change = <K extends keyof State,>(key: K) => (value:State[K]) => set(old=>({...old,[key]:value}))
      return <Stack gap={8} style={{padding:12,'--scope-radius':'13px'}}>
        <Select label="Скорость" options={speeds} value={state.speed} onValueChange={change('speed')} />
        <Range label="Уровень" min={0} max={1} step={0.1} value={state.gain} formatValue={v=>Math.round(v*100)+' %'} onValueChange={change('gain')} />
        <NumberField label="Количество" value={state.count} onValueChange={change('count')} />
        <Switch label="Включено" checked={state.enabled} onValueChange={change('enabled')} />
        <Checkbox label="Повтор" checked={state.repeat} onValueChange={change('repeat')} />
        <RadioGroup label="Каналы" options={['Моно','Стерео']} value={state.mode} onValueChange={change('mode')} />
        <TextArea label="Заметка" rows={1} value={state.note} onValueChange={change('note')} />
        <ColorPicker label="Цвет" value={state.color} onValueChange={change('color')} />
        <Progress label="Готовность" value={state.gain} max={1} />
        <output hidden>{JSON.stringify(state)}</output>
      </Stack>
    }
  `,
}

const server = await preview({ preview: { host: '127.0.0.1', port: 4427 } })
let browser
try {
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  page.setDefaultTimeout(7500)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => window.scope && navigator.serviceWorker.controller)
  await page.context().setOffline(true)
  await page.evaluate(async (source) => {
    const dir = 'apps/controls.app/'
    for (const [file, text] of Object.entries(source)) scope.fs.write(dir + file, text)
    await scope.open('editor', dir + 'renderer.tsx')
  }, source)
  await page.locator('.editor .tabs .selected').press('F5')
  const app = page.locator('[data-window=draft_controls]')
  const frame = app.frameLocator('iframe')
  const state = async () => JSON.parse(await frame.locator('output').textContent())
  const speed = frame.getByRole('combobox', { name: 'Скорость' })
  const popup = frame.locator('select:open')
  await speed.click()
  await popup.waitFor()
  assert.deepEqual(
    await speed.evaluate((control) => {
      const style = getComputedStyle(control, '::picker(select)')
      return [style.appearance, style.borderTopLeftRadius]
    }),
    ['base-select', '13px'],
  )
  const disabled = frame.getByRole('option', { name: 'Средняя' })
  assert.equal(await disabled.isDisabled(), true)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Escape')
  await popup.waitFor({ state: 'hidden' })
  assert.equal((await state()).speed, 1)
  await speed.press('Space')
  await popup.waitFor()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await popup.waitFor({ state: 'hidden' })
  assert.equal((await state()).speed, 2)
  await speed.click()
  await frame.getByRole('option', { name: 'Обычная' }).click()
  assert.equal((await state()).speed, 1)

  const range = frame.getByRole('slider', { name: 'Уровень' })
  assert.equal(await range.inputValue(), '0.4')
  assert.equal(await range.getAttribute('aria-valuetext'), '40 %')
  await range.press('ArrowRight')
  await frame.getByText('50 %', { exact: true }).waitFor()
  assert.equal(await range.getAttribute('aria-valuetext'), '50 %')
  const count = frame.getByLabel('Количество')
  await count.fill('')
  assert.equal((await state()).count, null)
  await count.fill('7')
  await frame.getByRole('switch', { name: 'Включено' }).press('Space')
  await frame.getByRole('checkbox', { name: 'Повтор' }).check()
  await frame.getByRole('radio', { name: 'Стерео' }).check()
  await frame.getByLabel('Заметка').fill('Проба')
  await frame.getByLabel('Цвет').fill('#556677')
  assert.deepEqual(await state(), {
    speed: 1,
    gain: 0.5,
    count: 7,
    mode: 'Стерео',
    enabled: true,
    repeat: true,
    note: 'Проба',
    color: '#556677',
  })
  assert.equal(await frame.getByRole('progressbar').evaluate((el) => el.value), 0.5)
  await app.locator('[data-action=close]').click()
  await app.waitFor({ state: 'detached' })
  assert.deepEqual(errors, [])
  console.log('✓ Offline TS/TSX, themed Select picker, keyboard navigation and typed UI values')
} finally {
  await browser?.close()
  await server.close()
}
