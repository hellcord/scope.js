import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'

const server = await preview({ preview: { host: '127.0.0.1', port: 4345 } })
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
const page = await browser.newPage({ viewport: { width: 1340, height: 840 }, reducedMotion: 'reduce' })
page.setDefaultTimeout(9500)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const bash = page.locator('.tty.bash').last()
let run = 0
async function command(line) {
  const file = 'command-' + ++run
  await page.evaluate(() => scope.focus('terminal'))
  await bash.locator('.xterm-rows').getByText(/❯/).first().waitFor()
  await bash.locator('textarea').focus()
  await page.keyboard.type('(' + line + ') > ' + file + ' 2>&1; echo $? > ' + file + '.status')
  await page.keyboard.press('Enter')
  await page.waitForFunction((path) => !!scope.fs.read(path + '.status'), file)
  return page.evaluate((path) => [Number(scope.fs.read(path + '.status')), scope.fs.read(path)], file)
}
async function install(commands, id = 'demoshell') {
  return page.evaluate(
    async ({ commands, id }) => {
      const dir = 'apps/' + id + '.app/'
      scope.fs.write(
        dir + 'manifest.json',
        JSON.stringify({ id, title: 'Моя команда', entry: 'index.html', commands }),
      )
      scope.fs.write(
        dir + 'index.html',
        `<h1>Приложение</h1><script type="module">
        import { pwd, exec } from 'std:process'
        import { readText } from 'std:fs'
        const here = (await exec('pwd').text()).trim()
        document.querySelector('h1').textContent = [pwd(), here, await readText('pwd-test.txt')].join('|')
      </script>`,
      )
      scope.fs.write(dir + 'cli/helper.js', 'export const msg = "OK"')
      scope.fs.write(
        dir + 'cli/start.js',
        `import { msg } from './helper.js'
    export default async ({name,args,cwd,open}) => {
      try { if (parent.scope) return 'unsafe' } catch {}
      if (args[0]==='open') return open()
      if (args[0]==='exit') return 9
      if (args[0]==='fail') throw Error('command failed')
      return JSON.stringify([msg,name,args,cwd])
    }`,
      )
      return scope.packages.install(dir)
    },
    { commands, id },
  )
}
try {
  await page.addInitScript(() => {
    if (window !== top) return
    localStorage['scope:project'] = JSON.stringify({
      'Applications/legacy.app/manifest.json': JSON.stringify({
        id: 'legacy',
        title: 'Прежняя программа',
      }),
      'Applications/legacy.app/index.html': 'saved',
      'apps/taken.app/manifest.json': 'old',
      'Applications/taken.app/manifest.json': 'keep',
      'apps/unrelated.txt': 'keep',
    })
  })
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => window.scope)
  await page.evaluate(async () => {
    scope.fs.write('Documents/file with spaces.js', 'let a=1')
    await scope.open('terminal')
  })
  assert.deepEqual(
    await page.evaluate(() =>
      [
        'apps/legacy.app/index.html',
        'Applications/legacy.app/index.html',
        'apps/taken.app/manifest.json',
        'apps/taken-2.app/manifest.json',
        'apps/unrelated.txt',
      ].map(scope.fs.read),
    ),
    ['saved', undefined, 'old', 'keep', 'keep'],
  )
  assert.deepEqual(
    await command('test ! -e /tmp/scope-bashrc && command -v editor && command -v scope'),
    [0, '/run/kw/bin/editor\n/run/kw/bin/scope\n'],
  )
  assert.deepEqual(await command('echo "export SCOPE_RC_TEST=loaded" >> ~/.bashrc'), [0, ''])
  await page.evaluate(() => scope.close('terminal'))
  await bash.waitFor({ state: 'detached' })
  await page.evaluate(() => scope.open('terminal'))
  assert.deepEqual(await command('echo "$SCOPE_RC_TEST"'), [0, 'loaded\n'])
  assert.deepEqual(await command('test -d ~/apps && test ! -d /packages && command -v code'), [
    0,
    '/run/kw/bin/code\n',
  ])
  for (const [id, selector] of [
    ['panel', '#bar time'],
    ['dock', '#dock button'],
  ]) {
    assert.deepEqual(await command('scope kill ' + id), [0, ''])
    await page.locator(selector).first().waitFor({ state: 'detached' })
    assert.deepEqual(await command('scope open ' + id), [0, ''])
    await page.locator(selector).first().waitFor()
  }
  console.log('✓ Bash · независимый перезапуск Panel и Dock')
  assert.deepEqual(await command('cd Documents && code .'), [0, ''])
  await page.locator('.editor .folder-head span[title="/home/user/Documents"]').waitFor()
  assert.deepEqual(await command('cd Documents && code "./file with spaces.js"'), [0, ''])
  await page.locator('.editor .tabs .selected[data-path="Documents/file with spaces.js"]').waitFor()
  assert.deepEqual(await command('code /apps/editor.app/manifest.json'), [0, ''])
  await page.locator('.editor .tabs .selected[data-path="/apps/editor.app/manifest.json"]').waitFor()
  console.log('✓ code · Bash, текущая папка, пробелы, абсолютный путь')
  const entry = 'cli/start.js'
  assert.equal(await install({ democtl: entry, demotwo: entry }), 'demoshell')
  assert.deepEqual(await command('cd apps && democtl "a b" "" "x;y"'), [
    0,
    JSON.stringify(['OK', 'democtl', ['a b', '', 'x;y'], '/home/user/apps']),
  ])
  assert.deepEqual(await command('demotwo exit'), [9, ''])
  assert.match((await command('demotwo fail'))[1], /command failed/)
  assert.deepEqual(await command('cd Documents && printf test > pwd-test.txt && democtl open'), [0, ''])
  await page
    .frameLocator('[data-app=demoshell] iframe')
    .getByText('/home/user/Documents|/home/user/Documents|test')
    .waitFor()
  await assert.rejects(install({ code: entry }, 'othercli'), /занята/)
  await assert.rejects(install({ ls: entry }, 'othercli'), /уже существует/)
  await assert.rejects(install({ scope: entry }, 'othercli'), /занятое/)
  await assert.rejects(install({ 'bad name': entry }), /Недопустимое/)
  await assert.rejects(install({ democtl: 'missing.js' }), /Не найден/)
  await assert.rejects(install({ notpublished: entry, cat: entry }), /уже существует/)
  assert.equal((await command('command -v notpublished'))[0], 1)
  assert.deepEqual(await command('demotwo exit'), [9, ''])
  await install({ democtl: entry })
  assert.equal((await command('command -v demotwo'))[0], 1)
  console.log('✓ Две команды, импорт JS, изоляция, код выхода, открытие окна, конфликты и откат')
  await page.reload()
  await page.waitForFunction(() => window.scope)
  await page.evaluate(() => {
    if (!document.querySelector('.tty.bash')) return scope.open('terminal')
  })
  assert.deepEqual(await command('democtl exit'), [9, ''])
  await page.evaluate(() => scope.open('files', '/apps'))
  const files = page.locator('.files.focused')
  await page.locator('#bar').getByText('Переход', { exact: true }).click()
  await page.locator('#menu').getByText('Мои программы', { exact: true }).click()
  const item = files.locator('[data-entry="/home/user/apps/demoshell.app"]')
  await item.getByText('Установлено').waitFor()
  await item.click({ button: 'right' })
  await page.locator('#menu').getByText('Убрать из меню', { exact: true }).click()
  await page.locator('dialog [type=submit]').click()
  await page.waitForFunction(() => !scope.packages.list().length)
  assert.equal((await command('command -v democtl'))[0], 1)
  assert.ok(await page.evaluate(() => scope.fs.read('apps/demoshell.app/cli/start.js')))
  const outside = async (version) =>
    page.evaluate(async (version) => {
      scope.fs.write(
        'Downloads/other.app/manifest.json',
        JSON.stringify({ id: 'other', title: 'Приложение', entry: 'index.html' }),
      )
      scope.fs.write('Downloads/other.app/index.html', version)
      await scope.packages.install('Downloads/other.app/')
    }, version)
  await outside('one')
  await Promise.all([outside('two'), page.locator('dialog [type=submit]').click()])
  assert.deepEqual(
    await page.evaluate(() => [
      scope.fs.read('apps/other.app/index.html'),
      scope.packages.list()[0].dir,
      scope.fs.read('apps/other-2.app/index.html'),
    ]),
    ['two', 'apps/other.app/', undefined],
  )
  await page.evaluate(() => scope.fs.write('apps/other.app/index.html', 'edited'))
  await Promise.all([outside('three'), page.locator('dialog [type=submit]').click()])
  assert.deepEqual(
    await page.evaluate(() => [
      scope.fs.read('apps/other.app/index.html'),
      scope.fs.read('apps/other-2.app/index.html'),
    ]),
    ['edited', 'three'],
  )
  console.log('✓ Перенос старых приложений и обновление внешнего пакета с сохранением локальных правок')
  assert.deepEqual(errors, [])
  console.log('✓ Перезагрузка, Мои приложения, удаление команды с сохранением исходников')
} catch (error) {
  console.error(
    errors,
    await page
      .locator('#toast,.tty,#startup,.files .list')
      .allInnerTexts()
      .then((rows) => rows.map((row) => row.slice(-500))),
  )
  throw error
} finally {
  await browser.close()
  await server.close()
}
