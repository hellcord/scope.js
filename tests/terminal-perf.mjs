import { chromium } from 'playwright-core'
import { preview } from 'vite'

const server = await preview({ preview: { host: '127.0.0.1', port: 4347 } })
let browser
try {
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  const page = await browser.newPage({ viewport: { width: 1340, height: 840 }, reducedMotion: 'reduce' })
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => window.scope)
  await page.evaluate(() => scope.open('terminal'))
  const tty = page.locator('.tty.bash').last()
  const rows = tty.locator('.xterm-rows')
  await rows.getByText(/❯/).first().waitFor()
  await tty.locator('textarea').focus()
  let id = 0
  async function measure(command) {
    const marker = 'DONE' + ++id
    await page.keyboard.insertText(command + '; echo DONE$((0+' + id + '))')
    await rows.evaluate((el, marker) => {
      window.result = new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(Error(el.innerText.slice(-250))), 60000)
        document.addEventListener(
          'keydown',
          () => {
            const start = performance.now()
            const observer = new MutationObserver(() => {
              if (!el.textContent.includes(marker)) return
              clearTimeout(timeout)
              observer.disconnect()
              resolve(Math.round(performance.now() - start))
            })
            observer.observe(el, { subtree: true, childList: true, characterData: true })
          },
          { once: true, capture: true },
        )
      })
    }, marker)
    await page.keyboard.press('Enter')
    return page.evaluate(() => window.result)
  }
  await measure(':')
  for (const [command, count] of [
    [':', 9],
    ['seq 100000 >/dev/null', 3],
    ['seq 100000', 3],
    ['printf "%s\\n" {1..10000}', 3],
    ['node -e "console.log(42)"', 3],
  ]) {
    const samples = []
    for (let i = 0; i < count; i++) samples.push(await measure(command))
    samples.sort((a, b) => a - b)
    console.log('%s ms', command, samples, 'median', samples[Math.floor(count / 2)])
  }
} finally {
  await browser?.close()
  await server.close()
}
