import { answer } from './tests/dialogs.mjs'
import { dropFiles } from './tests/drop.mjs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const withLinux = process.argv.includes('--linux')
const server = await preview({ preview: { port: 4251, host: '127.0.0.1' } })
let browser
try {
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  const watch = (page) => {
    page.on('pageerror', (error) => errors.push(String(error)))
    page.on('console', (message) => {
      if (message.type() === 'error' && message.text().includes('update listener:'))
        errors.push(message.text())
    })
  }
  watch(p)
  p.setDefaultTimeout(20000)
  await p.goto(server.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' })
  assert.equal(await p.evaluate(() => crossOriginIsolated), true)
  const app = (id) => p.locator('[data-app="' + id + '"]')
  const button = (root, key) => root.locator('[data-action="' + key + '"]').first()
  const dock = (id) => p.click('[data-id="' + id + '"]')
  const codeMenu = async (name) => {
    await app('editor').locator('.tabs .selected').click()
    await p.locator('.app-menubar').getByText('Код', { exact: true }).click()
    await p.locator('#menu').getByText(name, { exact: true }).click()
  }
  const checkAuto = async () => {
    await codeMenu('Режим запуска')
    const auto = p.locator('#menu button').filter({ hasText: 'Автоматически' })
    assert.equal(await auto.locator('small').innerText(), '✓')
    await auto.click()
  }
  const quickOpen = async (path) => {
    await p.locator('.monaco-editor textarea.inputarea').focus()
    await p.keyboard.press('ControlOrMeta+p')
    const input = app('editor').locator('.picker input')
    await input.fill(path)
    await input.press('Enter')
    await p.locator('.tabs .selected[data-path="' + path + '"]').waitFor()
  }
  await p.locator('#logo').waitFor()
  assert.equal(await p.locator('section.window').count(), 0)
  await dock('editor')
  await p.evaluate(() => {
    scope.open('editor', 'main.js')
  })
  await dock('browser')
  assert.equal(await p.locator('.guest iframe').count(), 0)
  assert.equal(await p.locator('.address input').inputValue(), '')
  await p.fill('.address input', 'fs:///index.html')
  await p.press('.address input', 'Enter')
  const tools = (page) => page.frameLocator('.inspector-frame:visible')
  const coin = async (page, n) => {
    await tools(page).getByText('Игра запущена!').first().waitFor()
    if (n > 1) await direct.locator('#collect').click()
    await tools(page)
      .getByText('Монеты: ' + n)
      .first()
      .waitFor()
  }
  assert.equal(await p.locator('[data-action=pop],[data-action=inspect]').count(), 0)
  const direct = p.frameLocator('.guest iframe:visible')
  await p.locator('.guest iframe').waitFor()
  await p.locator('.guest-message').waitFor({ state: 'hidden' })
  await direct.locator('#collect').click()
  assert.equal(await direct.locator('#count').innerText(), '1')
  await button(app('browser'), 'devtools').click()
  const panel = (name) =>
    tools(p).getByText(name, { exact: true }).filter({ visible: true }).first().click()
  await panel('Console')
  await coin(p, 1)
  await button(app('browser'), 'min').click()
  await app('browser').waitFor({ state: 'hidden' })
  await dock('browser')
  await app('browser').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  await coin(p, 2)
  const split = p.locator('.split')
  const pos = await split.boundingBox()
  await p.mouse.move(pos.x + 80, pos.y + 4)
  await p.mouse.down()
  await p.mouse.move(pos.x + 80, pos.y - 60)
  await p.mouse.up()
  assert.ok((await split.boundingBox()).y < pos.y - 45)
  await panel('Sources')
  await panel('Network')
  await panel('Console')
  await button(app('browser'), 'tab').click()
  await p.locator('.start-page').waitFor()
  await button(app('browser'), 'choose').click()
  const fileSearch = p.locator('.file-dialog input')
  await fileSearch.fill('not-here')
  await fileSearch.press('Enter')
  await p.locator('.file-dialog').getByText('Файл не найден').waitFor()
  await fileSearch.press('Escape')
  await p.fill('.address input', 'examples/views.html')
  await p.press('.address input', 'Enter')
  await p.locator('.web-tabs .selected').getByText('Просмотры').waitFor()
  await button(app('browser'), 'server').click()
  await p.waitForFunction(() =>
    document.querySelector('.address input').value.startsWith('http://localhost:8080'),
  )
  await direct.locator('#collect').click()
  assert.equal(await direct.locator('#count').innerText(), '1')
  await button(app('browser'), 'server').click()
  await p.locator('.web-tabs button').first().click()
  assert.equal(await direct.locator('#count').innerText(), '2')
  await coin(p, 3)
  console.log('✓ Вкладки, прямой просмотр, сервер и DevTools')
  await p.locator('.monaco-editor textarea.inputarea').focus()
  await p.keyboard.press('ControlOrMeta+a')
  await p.keyboard.insertText("console.log('edited', 6 * 7)")
  await p
    .locator('.monaco-editor .view-line')
    .filter({ hasText: /edited/ })
    .waitFor()
  await codeMenu('Запустить')
  await tools(p)
    .getByText(/edited/)
    .first()
    .waitFor()
  await codeMenu('Анализ AST')
  await app('ast')
    .getByText(/BinaryExpression/)
    .click()
  await p.locator('.editor .monaco-editor .selected-text').first().waitFor()
  await app('ast').getByText('JSON', { exact: true }).click()
  assert.match(await app('ast').locator('.tree').innerText(), /BinaryExpression/)
  await button(app('ast'), 'close').click()
  await dock('files')
  await button(app('files'), 'disk').click()
  await p.keyboard.press('Alt+Shift+n')
  await answer(p, 'src/test.js')
  await p.locator('.tabs .selected').getByText('test.js').waitFor()
  await p.keyboard.insertText('console.log(1234)')
  await p.waitForFunction(() => scope.fs.read('src/test.js') === 'console.log(1234)')
  await dock('files')
  const search = app('files').getByRole('searchbox')
  await search.fill('test.js')
  assert.equal(await app('files').locator('.volume-row').count(), 1)
  await button(app('files'), 'close').click()
  await quickOpen('examples/types.js')
  await quickOpen('src/test.js')
  await codeMenu('Анализ AST')
  await app('ast').getByText('CallExpression', { exact: false }).first().waitFor()
  await button(app('ast'), 'close').click()
  assert.equal(await app('ast').count(), 0)
  console.log('✓ Редактирование, запуск, AST и создание файла')
  for (const [id, tag] of [
    ['video', 'video'],
    ['music', 'audio'],
  ]) {
    await dock(id)
    if (id === 'video') {
      await button(app(id), 'catalog').click()
      assert.equal(await app(id).locator('.playlist').isVisible(), false)
      await app(id).locator('select').selectOption('1.5')
      assert.equal(
        await app(id)
          .locator('video')
          .evaluate((v) => v.playbackRate),
        1.5,
      )
      await button(app(id), 'catalog').click()
    } else {
      await button(app(id), 'repeat').click()
      assert.ok(
        await app(id)
          .locator('audio')
          .evaluate((a) => a.loop),
      )
      await app(id).getByRole('slider', { name: 'Громкость' }).fill('37')
      assert.equal(
        await app(id)
          .locator('audio')
          .evaluate((a) => a.volume),
        0.37,
      )
    }
    await app(id)
      .locator(tag)
      .evaluate((e) => e.play())
    await p.waitForFunction((t) => document.querySelector(t).currentTime > 0.4, tag)
    await button(app(id), 'min').click()
    await app(id).waitFor({ state: 'hidden' })
    await dock(id)
    await p.waitForFunction((t) => document.querySelector(t)?.currentTime > 1, tag)
    await button(app(id), 'close').click()
  }
  console.log('✓ Оба плеера продолжают воспроизведение')
  await p.getByText('Справка', { exact: true }).click()
  await p.getByText('О проекте', { exact: true }).click()
  assert.equal(
    await app('about')
      .frameLocator('iframe.app-frame')
      .getByText('unkernel', { exact: true })
      .getAttribute('href'),
    'https://github.com/pithings/unkernel',
  )
  assert.equal(
    await app('about').frameLocator('iframe.app-frame').getByText('Лицензии').getAttribute('href'),
    '/_linux/licenses.txt',
  )
  await button(app('about'), 'close').click()
  if (withLinux) {
    await codeMenu('Запустить')
    await p
      .locator('.tty.bash')
      .getByText(/1234/)
      .first()
      .waitFor({ timeout: 150000 })
      .catch(async (e) => {
        console.error(
          'Ошибка запуска',
          await p.evaluate(() => ({
            path: document.querySelector('.tabs .selected')?.dataset.path,
            windows: scope.ps(),
            terminal: document.querySelector('[data-app=terminal]')?.innerText.slice(-450),
          })),
          errors,
        )
        throw e
      })
    assert.match(await p.locator('.tty.bash').innerText(), /1234/)
    assert.equal(await app('terminal').count(), 1)
    console.log('✓ Запуск Node.js из редактора')
    await dock('editor')
    await quickOpen('main.js')
    await p.evaluate(() => scope.fs.write('main.js', "console.log('node-result-' + (6 * 7))"))
    await checkAuto()
    await p.locator('.app-menubar').getByText('Код', { exact: true }).click()
    await p.locator('#menu').getByText('Запустить в Node.js').click()
    await p
      .waitForFunction(
        () => document.querySelector('.tty.bash').innerText.match(/node-result-42[\s\S]*❯\s*$/) !== null,
        null,
        { timeout: 60000 },
      )
      .catch(async (e) => {
        console.error(await app('terminal').innerText())
        throw e
      })
    assert.match(await p.locator('.tty.bash').innerText(), /node-result-42[\s\S]*❯\s*$/)
    await dock('editor')
    await checkAuto()
    await quickOpen('examples/server.cjs')
    await codeMenu('Запустить')
    await p.waitForFunction(
      () => document.querySelector('.tty.bash').innerText.includes('localhost:3000'),
      null,
      { timeout: 120000 },
    )
    await p.locator('.tty.bash textarea').focus()
    await p.keyboard.press('Control+c')
    await p.keyboard.type('echo stopped-$((6*7))')
    await p.keyboard.press('Enter')
    await p.locator('.bash .xterm-rows').getByText('stopped-42', { exact: true }).waitFor()
    await dock('files')
    await dock('terminal')
    assert.equal(await app('terminal').locator('[data-action=processes],[data-action=sync]').count(), 0)
    await p.evaluate(() => scope.open('monitor'))
    await app('monitor').locator('[data-process=monitor]').waitFor()
    const filesProcess = p.locator('[data-process=files]')
    await filesProcess.locator('code').last().getByText(/^\d+$/).waitFor()
    await button(filesProcess, 'end').click()
    await app('files').waitFor({ state: 'detached' })
    await filesProcess.waitFor({ state: 'detached' })
    await button(app('monitor'), 'close').click()
    await p.evaluate(() => scope.focus('terminal'))
    console.log('✓ Остановка Node.js, PID и завершение из Monitor')
    const terminal = app('terminal')
    assert.equal(await terminal.locator('.xterm').count(), 1)
    await terminal.locator('.tty.bash textarea').focus()
    await p.keyboard.type('echo 777 > hi.js; cat hi.js')
    await p.keyboard.press('Enter')
    await p.waitForFunction(() => document.querySelector('.bash').innerText.includes('\n777'))
    await button(terminal, 'min').click()
    await terminal.waitFor({ state: 'hidden' })
    await dock('terminal')
    await p.waitForFunction(() => scope.fs.read('hi.js')?.trim() === '777', null, { timeout: 45000 })

    const command = async (line) => {
      await p.locator('.tty.bash textarea').focus()
      await p.keyboard.type(line)
      await p.keyboard.press('Enter')
    }
    await p.evaluate(async () => {
      scope.fs.write(
        'apps/demo/manifest.json',
        JSON.stringify({ id: 'demo', title: 'Программа', entry: 'index.html' }),
      )
      scope.fs.write('apps/demo/index.html', '<h1>Проверка</h1>')
      await scope.packages.install('apps/demo/')
    })
    await command('scope open demo')
    await p.frameLocator('[data-app=demo] iframe').getByText('Проверка').waitFor()
    await p.waitForFunction(() => scope.ps().some((p) => p.id === 'demo' && p.pid))
    await dock('terminal')
    await command('scope kill demo')
    await p.locator('[data-app=demo]').waitFor({ state: 'detached' })
    console.log('✓ Запуск и завершение установленного HTML-пакета из Bash')
    await command('terminal')
    const second = p.locator('[data-window="terminal:2"]')
    await second.locator('.tty.bash textarea').focus()
    await p.keyboard.type('export LOCAL_SCOPE=second; echo isolated-$LOCAL_SCOPE')
    await p.keyboard.press('Enter')
    await second.locator('.tty.bash').getByText('isolated-second').first().waitFor()
    await p.waitForFunction(
      () => scope.ps().filter((proc) => proc.app === 'terminal' && proc.pid).length === 2,
    )
    await p.evaluate(() => {
      scope.focus('terminal')
    })
    await p.locator('[data-window=terminal] .tty.bash textarea').focus()
    await p.keyboard.type('echo first-${LOCAL_SCOPE:-empty}')
    await p.keyboard.press('Enter')
    await p.locator('[data-window=terminal] .tty.bash').getByText('first-empty').first().waitFor()
    await p.keyboard.type('scope kill terminal:2')
    await p.keyboard.press('Enter')
    await second.waitFor({ state: 'detached' })
    console.log('✓ Два независимых сеанса Bash, завершение второго через scope kill')
    await command('scope kill desktop')
    await p.locator('#recover').waitFor()
    await command('desktop')
    await p.locator('#bar').waitFor()
    await command('scope kill editor')
    await app('editor').waitFor({ state: 'hidden' })
    await command('editor src/test.js')
    await app('editor').waitFor()
    await p.locator('.tabs .selected').getByText('test.js').waitFor()
    await dock('terminal')
    await command('music')
    await app('music').waitFor()
    await button(app('music'), 'min').click()
    await app('music').waitFor({ state: 'hidden' })
    await command('scope ps')
    await p.waitForFunction(() => /\d+ +music/.test(document.querySelector('.tty.bash').innerText))
    const [, pid] = (await p.locator('.tty.bash').innerText()).match(/(\d+) +music/)
    await dock('music')
    await app('music').waitFor()
    await dock('terminal')
    await command('kill -9 ' + pid)
    await app('music').waitFor({ state: 'hidden' })
    await command('echo "<title>Shell</title>" > shell.html')
    await command('browser file:///home/user/shell.html')
    await p.locator('.web-tabs .selected').getByText('Shell').waitFor()
    await dock('terminal')
    const linuxEntries = await p.evaluate(async () => {
      await scope.disk.writeFile('/mnt/linux/home/user/from-ui.txt', 'hello', true)
      return (await scope.disk.list('/mnt/linux/home/user')).map((x) => x.name)
    })
    assert.ok(linuxEntries.includes('from-ui.txt'))
    assert.ok(!linuxEntries.includes('scope'))
    assert.ok(linuxEntries.includes('Desktop'))
    assert.ok(linuxEntries.includes('Documents'))
    assert.ok(linuxEntries.includes('Downloads'))
    assert.deepEqual(
      await p.evaluate(async () => {
        await scope.disk.writeFile('/home/user/Downloads/data.bin', new Uint8Array([0, 24, 255]))
        await scope.disk.copy('/home/user/Downloads/data.bin', '/mnt/linux/home/user/data.bin')
        await scope.disk.copy('/mnt/linux/home/user/data.bin', '/home/user/Documents/data.bin')
        return Array.from(await scope.disk.readFile('/home/user/Documents/data.bin'))
      }),
      [0, 24, 255],
    )
    console.log('✓ Двоичные файлы доступны по старому и новому пути')
    await command('echo tty-$(cat from-ui.txt) > via-linux.txt; pwd > Documents/cwd.txt')
    await p.waitForFunction(() => scope.fs.read('via-linux.txt')?.trim() === 'tty-hello')
    await p.waitForFunction(() => scope.fs.read('Documents/cwd.txt')?.trim() === '/home/user')
    await p.evaluate(() => {
      scope.fs.write('hello.py', 'import sys\nprint(sys.version_info.major * 14)')
      scope.fs.write('hello.cpp', '#include <iostream>\nint main() { std::cout << 6 * 7; }')
    })
    await command('python hello.py > py.txt && python3 hello.py >> py.txt')
    await p.waitForFunction(() => scope.fs.read('py.txt')?.trim() === '42\n42')
    await command('g++ -std=c++17 hello.cpp -o hello && ./hello > cpp.txt')
    await p.waitForFunction(() => scope.fs.read('cpp.txt') === '42', null, { timeout: 90000 })
    console.log('✓ Python 3, компиляция и запуск C++ в Linux')
    await p.evaluate(() =>
      scope.fs.write(
        'examples/server.cjs',
        scope.fs.read('examples/server.cjs').replace(
          '  response.setHeader',
          `
    if (request.method==='POST') {
      let n=0
      request.on('data',c=>n+=c.length)
      request.on('end',()=>response.end(Buffer.alloc(n*20,42)))
      return
    }
    response.setHeader`,
        ),
      ),
    )
    await command('node examples/server.cjs')
    await p.waitForFunction(
      () => document.querySelector('.tty.bash').innerText.includes('localhost:3000'),
      null,
      { timeout: 60000 },
    )
    await button(app('terminal'), 'min').click()
    await p.fill('.address input', 'localhost:3000')
    await p.press('.address input', 'Enter')
    await p.locator('.web-tabs .selected').getByText('Node.js').waitFor({ timeout: 45000 })
    await direct.getByText('Привет из Node.js!').waitFor()
    const received = await direct.locator('h1').evaluate(async () => {
      // Repeated loopback requests must release their vsock streams.
      for (let i = 0; i < 40; i++) {
        const head = await fetch('/check-' + i, { method: 'HEAD' })
        if (!head.ok || (await head.text()) !== '') throw Error('HEAD failed at ' + i)
      }
      const r = await fetch('/echo', { method: 'POST', body: 'z'.repeat(250000) })
      const data = new Uint8Array(await r.arrayBuffer())
      return [r.status, data.length, data.at(-1)]
    })
    assert.deepEqual(received, [200, 5000000, 42])
    console.log('✓ Диск Linux доступен из Bash, POST 250 КБ и ответ 5 МБ')
    console.log('✓ Запуск приложения, завершение по PID и локальный HTTP через Bash')
    console.log('✓ Linux, Node.js, ввод в Bash и общая домашняя папка')
  }

  await p.locator('[data-id=music]').click({ button: 'right' })
  await p.getByText('Добавить на рабочий стол', { exact: true }).click()
  await p.locator('.shortcut').getByText('Music').waitFor()
  await button(app('editor'), 'min').click()
  await app('editor').waitFor({ state: 'hidden' })
  await dock('editor')
  await app('editor').waitFor()
  await button(app('editor'), 'max').click()
  await app('editor').locator('.titlebar').waitFor()
  await button(app('editor'), 'max').click()
  await dock('settings')
  await p.locator('input[type=checkbox]').first().check()
  await button(app('settings'), 'reset').click()
  assert.equal(await p.locator('input[type=checkbox]').first().isChecked(), false)
  await p.locator('input[type=checkbox]').first().check()
  await button(app('settings'), 'close').click()
  await p.reload({ waitUntil: 'domcontentloaded' })
  await p.locator('.monaco-editor .view-line').filter({ hasText: '1234' }).waitFor()
  assert.equal(await p.locator('html').getAttribute('class'), 'light')
  await p.getByText('Вид', { exact: true }).click()
  await p.getByText('Скрыть панели для записи', { exact: true }).click()
  assert.ok(await p.locator('#dock').isHidden())
  await p.keyboard.press('Escape')
  assert.ok(await p.locator('#dock').isVisible())

  const dir = await mkdtemp(join(tmpdir(), 'scope-fixture-'))
  try {
    await mkdir(join(dir, 'lesson', 'src'), { recursive: true })
    await writeFile(join(dir, 'lesson', 'src', 'test.js'), 'console.log(5)')
    await writeFile(
      join(dir, 'lesson', 'index.html'),
      '<title>Папка</title><script src="src/test.js"></script>',
    )
    await p.evaluate(() => {
      scope.focus('editor')
    })
    await dropFiles(p, '.editor .code', [join(dir, 'lesson')])
    await p.locator('aside .file[data-path="lesson/src/test.js"]').waitFor()
    assert.equal(await p.locator('.folder-head span').getAttribute('title'), '/home/user/lesson')
    await p.locator('aside .file[data-path="lesson/index.html"] button').dblclick()
    await codeMenu('Запустить')
    await p.locator('.web-tabs .selected').getByText('Папка', { exact: true }).waitFor()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
  console.log('✓ Импорт вложенной папки и переход из редактора в браузер')
  await dock('editor')
  const title = app('editor').locator('.titlebar')
  const rect = await title.boundingBox()
  await p.mouse.move(rect.x + 120, rect.y + 14)
  await p.mouse.down()
  await p.mouse.move(98, 17, { steps: 5 })
  await p.mouse.up()
  assert.ok((await title.boundingBox()).y < 12)
  await dock('editor')
  await p.setViewportSize({ width: 390, height: 844 })
  await p.evaluate(() => {
    window.scope.focus('browser')
  })
  await p.locator('.guest iframe:visible').waitFor()
  assert.deepEqual(errors, [])
  console.log('✓ Настройки, запись, мобильный экран и сохранение между сессиями')
} finally {
  await browser?.close()
  await server.close()
}
