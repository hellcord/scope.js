import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { createServer } from 'node:http'
import { once } from 'node:events'
import assert from 'node:assert/strict'

// Fixed local workload. No outside site, machine-specific pass threshold, or remote runtime.
const assets = new Map()
const pageHTML = `<!doctype html><meta charset="utf-8"><title>Scroll fixture</title>
<link rel=icon href="data:,">
<style>
body{margin:0;background:linear-gradient(105deg,#171820,#6657ac);font:16px/40px monospace;color:#e3defc}
div{padding-left:50px;border-bottom:1px solid #8384a0}
div:nth-child(odd){background:#22446650}
i{position:fixed;inset:0 auto auto 0;background:#05f135;width:32px;height:32px}
</style>
${Array.from({ length: 500 }, (_, i) => '<div>const entry' + i + ' = { name: "Scope.js", value: ' + i + ' }</div>').join('')}
<i></i>
<script>
let flag=false
addEventListener('pointerdown',()=>{document.querySelector('i').style.background=(flag=!flag)?'#ee0520':'#05f135'})
</script>
${Array.from({ length: 16 }, (_, i) => '<script defer src="/asset-' + i + '.js"></script>').join('')}`
const fixture = createServer((req, res) => {
  if (req.url === '/motion') {
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end(
      '<title>Motion</title><style>body{background:#622;animation:changing .4s infinite alternate}@keyframes changing{to{background:#28c}}</style>',
    )
  } else if (req.url.startsWith('/asset-')) {
    assets.set(req.url, (assets.get(req.url) || 0) + 1)
    res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'public,max-age=600' })
    res.end('void 0')
  } else {
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
    res.end(pageHTML)
  }
})
fixture.listen(0, '127.0.0.1')
await once(fixture, 'listening')
const host = 'http://127.0.0.1:' + fixture.address().port
const server = await preview({ preview: { port: 4256, host: '127.0.0.1' } })
let browser
try {
  browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  })
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  p.setDefaultTimeout(15000)
  const errors = []
  p.on('pageerror', (err) => errors.push(err.message))

  const sockets = []
  p.on('websocket', (socket) => sockets.push(socket.url()))
  await p.goto(server.resolvedUrls.local[0], { waitUntil: 'domcontentloaded' })
  await p.click('[data-id=browser]')
  assert.equal(await p.locator('.guest iframe').count(), 0)
  assert.equal(await p.locator('.address input').inputValue(), '')
  await p.fill('.address input', 'fs:///index.html')
  await p.press('.address input', 'Enter')
  const doc = p.frameLocator('.guest iframe:visible')
  const submit = async (url) => {
    await p.fill('.address input', url)
    await p.press('.address input', 'Enter')
  }
  await p.locator('.guest iframe').waitFor()
  await p.locator('.guest-message').waitFor({ state: 'hidden' })
  await doc.locator('#collect').click()
  await doc.locator('#collect').press('ControlOrMeta+f')
  const search = p.getByRole('searchbox', { name: 'Найти на странице' })
  await search.fill('NonexistentTerm')
  await p.locator('.page-search small').getByText('Не найдено').waitFor()
  await search.fill('Собрать')
  await p.waitForFunction(() => document.querySelector('.page-search small').textContent === '')
  assert.equal(await doc.locator('body').evaluate(() => window.getSelection().toString()), 'Собрать')
  await search.press('Escape')
  await p.click('.browser [data-action=max]')
  await p.locator('.browser').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  async function open(path) {
    const start = Date.now()
    await submit(host + path)
    await doc.locator('i').waitFor()
    return Date.now() - start
  }
  const setupMs = await open('/a')
  assert.equal(await p.locator('.browser [data-action=devtools]').isDisabled(), true)
  const link = p.locator('.address .open-site')
  assert.equal(await link.getAttribute('href'), host + '/a')
  assert.equal(await link.getAttribute('target'), '_blank')
  assert.equal(p.context().pages().length, 1)
  await doc.locator('i').click()
  assert.equal(
    await doc.locator('i').evaluate((el) => getComputedStyle(el).backgroundColor),
    'rgb(238, 5, 32)',
  )
  const scroll = await doc.locator('body').evaluate(async () => {
    const start = performance.now()
    let ticks = 0
    while (performance.now() - start < 2400) {
      await new Promise((resolve) => requestAnimationFrame(resolve))
      scrollBy(0, 52)
      ticks++
    }
    return { ticks, scrollY, ms: Math.round(performance.now() - start) }
  })
  assert.ok(scroll.scrollY > 100)
  await p.click('.browser [data-action=tab]')
  const secondMs = await open('/b')
  await p.locator('.web-tabs button').first().click()
  assert.equal(await doc.locator('body').evaluate(() => scrollY), scroll.scrollY)
  assert.equal(assets.size, 16)
  assert.ok(
    [...assets.values()].every((count) => count === 1),
    'Cache not used',
  )
  await submit('fs:///examples/views.html')
  await doc.locator('#increment').click()
  assert.equal(await p.locator('.browser [data-action=devtools]').isEnabled(), true)
  await p.click('.browser [data-action=back]')
  await doc.locator('i').waitFor()
  assert.equal(await p.locator('.browser [data-action=devtools]').isDisabled(), true)
  await p.click('.browser [data-action=next]')
  await doc.locator('#increment').waitFor()
  assert.equal(await p.locator('.browser [data-action=devtools]').isEnabled(), true)
  assert.deepEqual(sockets, [], 'Standalone preview opened a socket')
  assert.equal(await p.locator('.guest canvas').count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    JSON.stringify({
      setupMs,
      secondMs,
      scroll,
      assetRequests: assets.size,
      websockets: sockets.length,
    }),
  )
} finally {
  await browser?.close()
  fixture.close()
  await server.close()
}
