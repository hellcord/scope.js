import { chromium } from 'playwright-core'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import { once, EventEmitter } from 'node:events'
import { WebSocketServer } from 'ws'

const server = await preview({ preview: { host: '127.0.0.1', port: 4359 } })
const languageServer = new WebSocketServer({ host: '127.0.0.1', port: 0, path: '/lsp' })
await once(languageServer, 'listening')
let browser
try {
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  const page = await browser.newPage({ viewport: { width: 1360, height: 840 } })
  page.setDefaultTimeout(15000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const messages = new EventEmitter()
  const next = async (method) =>
    (await once(messages, method, { signal: AbortSignal.timeout(15000) }))[0]
  const endpoint = 'ws://127.0.0.1:' + languageServer.address().port + '/lsp'
  const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 4 } }
  languageServer.on('connection', (socket) => {
    const send = (body) => socket.send(JSON.stringify({ jsonrpc: '2.0', ...body }))
    socket.on('message', (raw) => {
      const { id, method, params } = JSON.parse(String(raw))
      messages.emit(method, params)
      if (method === 'initialize')
        send({
          id,
          result: {
            capabilities: {
              textDocumentSync: 2,
              completionProvider: {},
              hoverProvider: true,
              definitionProvider: true,
            },
          },
        })
      if (method === 'textDocument/hover') send({ id, result: { contents: 'Scope LSP hover' } })
      if (method === 'textDocument/definition')
        send({ id, result: { uri: params.textDocument.uri, range } })
      if (method === 'textDocument/didOpen')
        send({
          method: 'textDocument/publishDiagnostics',
          params: {
            uri: params.textDocument.uri,
            version: params.textDocument.version,
            diagnostics: [{ range, severity: 1, message: 'LSP fixture error' }],
          },
        })
      if (method === 'textDocument/completion') send({ id, result: [{ label: 'scopeLspFixture' }] })
      if (method === 'shutdown') send({ id, result: null })
    })
  })
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => window.scope)
  await page.evaluate(async () => {
    scope.fs.write('fixture.txt', 'test')
    scope.fs.write('diagnostics.ts', 'const value: number = "string"')
    await scope.open('editor', 'diagnostics.ts')
  })
  const code = page.locator('.window.editor .monaco-editor').first()
  await code.locator('.squiggly-error').first().waitFor()
  await page.evaluate(async () => {
    scope.fs.write(
      'sdk-check.ts',
      "import { exec } from 'std:process'\nimport { open } from 'app:editor'\nexec('pwd').text()\nopen(42)",
    )
    await scope.open('editor', 'sdk-check.ts')
  })
  await code.locator('.squiggly-error').first().waitFor()
  await page.locator('.editor [data-action=problems]').filter({ hasText: '⚠ 1' }).waitFor()
  assert.equal(await code.locator('.squiggly-error').count(), 1)
  await page.evaluate(async () => {
    scope.fs.write('pretty.ts', 'const obj={key:"text",other:1};')
    await scope.open('editor', 'pretty.ts')
  })
  await code.locator('.view-lines').click()
  await page.keyboard.press('Shift+Alt+f')
  await page.waitForFunction(
    () => scope.fs.read('pretty.ts') === "const obj = { key: 'text', other: 1 }\n",
    null,
    { timeout: 7000 },
  )
  await page.keyboard.press('ControlOrMeta+z')
  await page.waitForFunction(() => scope.fs.read('pretty.ts').startsWith('const obj={'))
  await page.locator('.app-menubar').getByText('Код', { exact: true }).click()
  await page.locator('#menu').getByText('Форматировать при сохранении', { exact: true }).click()
  await code.locator('.view-lines').click()
  await page.keyboard.press('ControlOrMeta+s')
  await page.waitForFunction(
    () => scope.fs.read('pretty.ts') === "const obj = { key: 'text', other: 1 }\n",
  )
  await page.evaluate(async () => {
    scope.fs.write('math.ts', 'export function double(n:number){return n*2}')
    scope.fs.write('caller.ts', "import {double} from './math'\ndouble(42)")
    await scope.open('editor', 'math.ts')
    await scope.open('editor', 'caller.ts')
  })
  await code.locator('.view-lines').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('F12')
  await page.locator('.editor .tabs .selected[data-path="math.ts"]').waitFor()
  for (const [file, source, expected] of [
    ['example.js', 'const obj={a:1}', 'const obj = { a: 1 }'],
    ['example.jsx', 'const el=<div/>', 'const el = <div />'],
    ['example.tsx', 'const el=<div/>', 'const el = <div />'],
    ['example.css', 'p{color:red}', 'color: red;'],
    ['example.html', '<div   title=demo><p>test</p></div>', '<div title="demo">'],
    ['example.json', '{"items":[1,2]}', '"items": [1, 2]'],
  ]) {
    await page.evaluate(
      async ([name, text]) => {
        scope.fs.write(name, text)
        await scope.open('editor', name)
      },
      [file, source],
    )
    await code.locator('.view-lines').click()
    await page.keyboard.press('Shift+Alt+f')
    await page
      .waitForFunction(([name, fragment]) => scope.fs.read(name).includes(fragment), [file, expected], {
        timeout: 5000,
      })
      .catch(async (error) => {
        console.error(file, await page.evaluate((name) => scope.fs.read(name), file))
        throw error
      })
  }
  await page.evaluate(() => scope.open('editor', 'fixture.txt'))
  await code.locator('.view-lines').getByText('test', { exact: true }).first().waitFor()
  await code.locator('.view-lines').click()
  await page.keyboard.press('F1')
  const palette = page.locator('.quick-input-widget:visible input').first()
  await palette.fill('>LSP')
  await page
    .locator('.quick-input-widget:visible .monaco-list-row')
    .filter({ hasText: 'LSP: Подключиться' })
    .first()
    .click()
  const input = page.locator('dialog input').first()
  await input.fill(endpoint)
  const opened = next('textDocument/didOpen')
  await input.press('Enter')
  const { textDocument } = await opened
  await page.locator('.editor footer [data-action=disconnect]').waitFor()
  assert.equal(textDocument.uri, 'file:///home/user/fixture.txt')
  assert.equal(textDocument.text, 'test')
  await code.locator('.squiggly-error').first().waitFor()
  await code.locator('.view-lines').click()
  await page.keyboard.press('End')
  const changed = next('textDocument/didChange')
  await page.keyboard.insertText(' ')
  const change = await changed
  assert.equal(change.contentChanges[0].text, ' ')
  assert.deepEqual(change.contentChanges[0].range.start, range.end)
  await page.keyboard.press('Control+Space')
  await code.locator('.suggest-widget').getByText('scopeLspFixture').first().waitFor()
  await page.keyboard.press('Escape')
  await page.keyboard.press('End')
  const definition = next('textDocument/definition')
  await page.keyboard.press('F12')
  assert.equal((await definition).textDocument.uri, textDocument.uri)
  await page
    .locator('.editor footer .position')
    .filter({ hasText: /ст\. 1$/ })
    .first()
    .waitFor({ timeout: 3000 })
  const hover = next('textDocument/hover')
  await code
    .locator('.view-line')
    .first()
    .hover({ position: { x: 12, y: 8 } })
  assert.equal((await hover).textDocument.uri, textDocument.uri)
  await page.getByText('Scope LSP hover').first().waitFor()
  const switched = next('textDocument/didClose')
  const reopened = next('textDocument/didOpen')
  await page.evaluate(() => scope.open('editor', 'math.ts'))
  assert.equal((await switched).textDocument.uri, textDocument.uri)
  const second = (await reopened).textDocument
  assert.equal(second.uri, 'file:///home/user/math.ts')
  assert.equal(second.languageId, 'typescript')
  const closed = next('textDocument/didClose')
  const exit = next('exit')
  await page.evaluate(() => scope.close('editor'))
  assert.equal((await closed).textDocument.uri, second.uri)
  await exit
  assert.deepEqual(errors, [])
  console.log('✓ Monaco · LSP, диагностика, изменения, подсказки, завершение')
} finally {
  await browser?.close()
  languageServer.close()
  await server.close()
}
