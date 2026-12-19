import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'
const server = await preview({ preview: { host: '127.0.0.1', port: 4447 } })
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  page.setDefaultTimeout(7500)
  const ready = () => page.waitForFunction(() => window.scope && navigator.serviceWorker.controller)
  await page.goto(server.resolvedUrls.local[0])
  await ready()
  await page.evaluate(async () => {
    const dir = 'Applications/legacy.app/'
    const source = {
      'manifest.json': JSON.stringify({ id: 'legacy', title: 'Прежняя программа', entry: 'index.html' }),
      'index.html': '<p>Прежний профиль</p>',
    }
    for (const [name, body] of Object.entries(source)) scope.fs.write(dir + name, body)
    scope.fs.write('apps/legacy.app/keep.txt', 'existing')
    scope.fs.write('Desktop/legacy.scope-link', JSON.stringify({ folder: dir }))
    await scope.disk.writeFile('/home/user/Applications/unrelated.txt', 'keep')
    localStorage.removeItem('scope:apps-v2')
    localStorage['scope:window:old:editor'] = JSON.stringify({
      tabs: [
        '/applications/timer.app/main.js',
        '/apps/editor.app/renderer.ts',
        '/apps/notes.app/index.html',
        dir + 'index.html',
      ],
      base: dir,
    })
    await new Promise((resolve, reject) => {
      const req = indexedDB.open('scope.js')
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction('library', 'readwrite')
        const store = tx.objectStore('library')
        store.delete('apps-v2')
        store.put({ dir, source }, 'program/legacy')
        tx.oncomplete = () => {
          db.close()
          resolve()
        }
        tx.onabort = () => reject(tx.error)
      }
    })
  })
  await page.context().setOffline(true)
  for (let i = 0; i < 2; i++) {
    await page.reload()
    await ready()
    assert.deepEqual(
      await page.evaluate(() => [
        scope.fs.read('apps/legacy.app/keep.txt'),
        scope.fs.read('Applications/unrelated.txt'),
        scope.fs.read('apps/legacy-2.app/index.html'),
        scope.fs.read('Applications/legacy.app/index.html'),
        JSON.parse(scope.fs.read('Desktop/legacy.scope-link')).folder,
        scope.packages.list().find((p) => p.id === 'legacy')?.dir,
        JSON.parse(localStorage['scope:window:old:editor']).tabs,
      ]),
      [
        'existing',
        'keep',
        '<p>Прежний профиль</p>',
        undefined,
        'apps/legacy-2.app/',
        'apps/legacy-2.app/',
        [
          '/apps/timer.app/main.ts',
          '/apps/editor.app/renderer.tsx',
          '/apps/notes.app/renderer.jsx',
          'apps/legacy-2.app/index.html',
        ],
      ],
    )
  }
  await page.evaluate(() => scope.open('legacy'))
  await page.frameLocator('[data-window=legacy] iframe').getByText('Прежний профиль').waitFor()
  console.log('✓ Обновление путей, конфликт имён, ссылки, вкладки, повторная загрузка и запуск офлайн')
} finally {
  await browser.close()
  await server.close()
}
