import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const server = await preview({ preview: { host: '127.0.0.1', port: 4293 } })
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
try {
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => window.scope)
  await page.click('[data-id=terminal]')
  const bash = page.locator('.tty.bash')
  await bash.locator('.xterm-rows').getByText(/❯/).first().waitFor()
  const command = async (line) => {
    await bash.locator('textarea').focus()
    await page.keyboard.type(line)
    await page.keyboard.press('Enter')
  }
  await page.evaluate(async () => {
    window.changes = []
    window.unwatch = scope.disk.watch('/home/user/Desktop', (event) => window.changes.push(event))
    await scope.disk.writeFile('/home/user/Downloads/data.bin', new Uint8Array([0, 24, 255]))
    scope.fs.write('message.txt', 'before')
  })
  await command(
    'mount | grep "on /home/user type 9p" > fs.txt; cp Downloads/data.bin Desktop/bytes.bin; cat message.txt > initial.txt',
  )
  await page.waitForFunction(() => scope.fs.read('initial.txt') === 'before')
  assert.match(await page.evaluate(() => scope.fs.read('fs.txt')), /type 9p/)
  await page.evaluate(() => scope.fs.write('message.txt', 'after-1234567'))
  await command(
    'cat message.txt > immediate.txt; mkdir -p "a b/empty"; ln -s ../message.txt "a b/link"; ln message.txt hard; chmod 755 message.txt; (sleep 1; echo bg > Desktop/bg.txt) & sleep 30 & echo $! > pid.txt',
  )
  await page.waitForFunction(() => scope.fs.read('pid.txt')?.trim())
  assert.equal(await page.evaluate(() => scope.fs.read('immediate.txt')), 'after-1234567')
  await page.locator('.shortcut[data-entry="/home/user/Desktop/bg.txt"]').waitFor()
  assert.equal(
    await page.evaluate(() => {
      window.unwatch()
      return (
        window.changes.some(
          (e) => e.source === 'linux' && e.paths.includes('/home/user/Desktop/bg.txt'),
        ) && window.changes.every((e) => e.paths.every((path) => path.startsWith('/home/user/Desktop/')))
      )
    }),
    true,
  )
  const pid = await page.evaluate(() => scope.fs.read('pid.txt').trim())
  await command('monitor')
  const monitor = page.locator('.monitor')
  const sleeper = monitor.locator('[data-process="pid-' + pid + '"]')
  await sleeper.waitFor()
  await monitor.getByRole('searchbox').fill(pid)
  assert.match(await sleeper.innerText(), /sleep/)
  await sleeper.locator('[data-action=end]').click()
  assert.equal(await page.locator('dialog[open]').count(), 0)
  await sleeper.waitFor({ state: 'detached' })
  await page.evaluate(() => scope.close('monitor'))
  console.log('✓ Реальное монтирование 9P, фоновые события и завершение Linux-процесса в Monitor')
  await page.evaluate(() => {
    window.moves = []
    window.unwatchMoves = scope.disk.watch('/home/user/a b', ({ move }) => {
      if (move) window.moves.push(move)
    })
  })
  await command(
    'mv "a b" moved; ln -s moved alias; echo x >> hard; rm immediate.txt; echo ok > done.txt',
  )
  await page.waitForFunction(() => scope.fs.read('done.txt')?.trim() === 'ok')
  assert.equal(await page.evaluate(() => scope.fs.read('immediate.txt')), undefined)
  assert.deepEqual(
    await page.evaluate(() => {
      window.unwatchMoves()
      return window.moves
    }),
    [{ from: '/home/user/a b', to: '/home/user/moved' }],
  )
  await page.evaluate(async () => {
    await scope.disk.writeFile('/home/user/alias/note.txt', 'via directory link')
    await scope.disk.move('/home/user/alias/note.txt', '/home/user/alias/test.txt')
  })
  assert.equal(await page.evaluate(() => scope.fs.read('moved/test.txt')), 'via directory link')
  await command(
    `node -e 'const fs=require("fs"); const w=fs.watch("message.txt",()=>{fs.writeFileSync("seen.txt",fs.readFileSync("message.txt"));w.close()}); fs.writeFileSync("ready","1")'`,
  )
  await page.waitForFunction(() => scope.fs.read('ready') === '1')
  const other = await page.context().newPage()
  await other.goto(page.url())
  await other.waitForFunction(() => window.scope)
  await other.evaluate(() => scope.fs.write('message.txt', 'other-page-12345'))
  await page.waitForFunction(() => scope.fs.read('seen.txt') === 'other-page-12345')
  await other.waitForFunction(() => scope.fs.read('seen.txt') === 'other-page-12345')
  await other.close()
  console.log('✓ Другая вкладка без Linux, уведомления fs.watch и чтение из Node.js')
  await page.evaluate(() => scope.close('terminal'))
  for (let n = 0; n < 2; n++) {
    await page.reload()
    await page.waitForFunction(() => window.scope)
    const result = await page.evaluate(async () => {
      const d = scope.disk
      const names = await d.list('/home/user')
      return {
        content: await d.readFile('/home/user/moved/link', 'utf8'),
        mode: names.find((x) => x.name === 'message.txt').mode & 511,
        empty: await d.list('/home/user/moved/empty'),
        bytes: [...(await d.readFile('/home/user/Desktop/bytes.bin'))],
        old: names.some((x) => x.name === 'scope'),
      }
    })
    assert.deepEqual(result, {
      content: 'other-page-12345',
      mode: 0o755,
      empty: [],
      bytes: [0, 24, 255],
      old: false,
    })
  }
  console.log('✓ После перезапуска сохранились двоичные файлы, пустые каталоги, ссылки и права')
} catch (error) {
  console.log(
    await browser
      .contexts()[0]
      ?.pages()[0]
      ?.locator('body')
      .innerText()
      .then((s) => s.slice(-980)),
  )
  throw error
} finally {
  await browser.close()
  await server.close()
}
