import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'

// Exercise the actual embedded frontend on a static build. No CDP connection to
// Chrome is used by Scope.js, and all external hostnames are unavailable.
const server = process.env.TEST_SITE
  ? null
  : await preview({ preview: { host: '127.0.0.1', port: 4259 } })
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
})
try {
  const p = await browser.newPage({ viewport: { width: 1200, height: 940 } })
  p.setDefaultTimeout(7500)
  const errors = []
  const sockets = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('websocket', (s) => sockets.push(s.url()))
  p.on('console', (m) => {
    // unkernel writes its successful disk initialization to stderr.
    if (
      /^\[host\] data disk: created from the template \(\d+ blocks\) in OPFS kwdisk\/scope-linux-v1$/.test(
        m.text(),
      )
    )
      return
    if (m.type() === 'error' && !m.text().includes('ERR_NAME_NOT_RESOLVED'))
      errors.push(m.text().slice(0, 200))
  })
  await p.goto(process.env.TEST_SITE || server.resolvedUrls.local[0])
  await p.click('[data-id=browser]')
  assert.equal(await p.locator('.guest iframe').count(), 0)
  assert.equal(await p.locator('.address input').inputValue(), '')
  await p.fill('.address input', 'fs:///index.html')
  await p.press('.address input', 'Enter')
  await p.click('.browser [data-action=max]')
  await p.locator('.browser').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  const guest = p.frameLocator('.guest iframe:visible')
  await guest.locator('#collect').click()
  assert.equal(await guest.locator('#count').innerText(), '1')
  const button = p.locator('[data-action=devtools]')
  await button.click()
  const ins = p.frameLocator('.inspector-frame:visible')
  const panel = (name) => ins.getByText(name, { exact: true }).filter({ visible: true }).first().click()
  const node = ins.locator('.webkit-html-attribute-value').getByText('collect', { exact: true }).first()
  await node.click()
  assert.equal(await guest.locator('#count').innerText(), '1')
  assert.ok(
    !(await p.locator('.guest iframe:visible').getAttribute('sandbox')).includes('allow-same-origin'),
  )
  const split = p.locator('.split')
  const box = await split.boundingBox()
  await p.mouse.move(box.x + 80, box.y + 4)
  await p.mouse.down()
  await p.mouse.move(box.x + 80, box.y - 200)
  await p.mouse.up()
  await p.click('[data-action=dockTools]')
  await p.locator('.split[aria-orientation=vertical]').waitFor()
  const divider = p.locator('.split')
  const before = await divider.getAttribute('aria-valuenow')
  await divider.press('ArrowLeft')
  assert.notEqual(await divider.getAttribute('aria-valuenow'), before)
  await p.click('[data-action=dockTools]')
  assert.equal(await guest.locator('#count').innerText(), '1')
  await panel('Console')
  await ins.getByText('Игра запущена!', { exact: true }).first().waitFor()
  const command = async (code) => {
    await ins.locator('.cm-content:visible').last().click()
    await p.keyboard.insertText(code)
    await p.keyboard.press('Enter')
  }
  await command('document.querySelector("button").style.color="red"')
  await guest.locator('button[style*="red"]').waitFor()
  await panel('Elements')
  await ins.getByText('red', { exact: true }).filter({ visible: true }).first().click()
  await p.keyboard.press('ControlOrMeta+a')
  await p.keyboard.insertText('green')
  await p.keyboard.press('Enter')
  await guest.locator('button[style*="green"]').waitFor()
  await guest.locator('#collect').click()
  assert.equal(await guest.locator('#count').innerText(), '2')
  await panel('Console')
  await ins
    .getByText(/Монеты: 2/)
    .first()
    .waitFor()
  await command("fetch('/main.js?check=1')")
  await panel('Network')
  await ins
    .getByText(/main.js\?check=1/)
    .first()
    .waitFor()
  await panel('Sources')
  await ins.getByText('main.js', { exact: true }).filter({ visible: true }).first().dblclick()
  await ins.getByText('collectCoin', { exact: true }).filter({ visible: true }).first().waitFor()
  await p.click('[data-action=tab]')
  await p.fill('.address input', 'examples/views.html')
  await p.press('.address input', 'Enter')
  await guest.locator('#increment').waitFor()
  await button.click()
  await panel('Elements')
  await ins
    .locator('.webkit-html-attribute-value')
    .getByText('increment', { exact: true })
    .first()
    .waitFor()
  await p.locator('.web-tabs button').first().click()
  assert.equal(await guest.locator('#count').innerText(), '2')
  await button.click()
  await button.click()
  await panel('Elements')
  await node.waitFor()
  assert.equal(await guest.locator('button').evaluate((n) => n.style.color), 'green')
  await p.context().setOffline(true)
  await p.click('.browser [data-action=reload]')
  await guest.locator('#collect').waitFor()
  await panel('Elements')
  await node.waitFor()
  assert.equal(await guest.locator('#count').innerText(), '0')
  assert.equal(await p.locator('.inspector-frame').count(), 2)
  assert.deepEqual(errors, [])
  assert.deepEqual(sockets, [])
  console.log(
    '✓ DevTools в iframe, живая консоль, правка CSS, запросы, исходники, изоляция вкладок и переподключение',
  )
} finally {
  await browser.close()
  await server?.close()
}
