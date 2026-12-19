import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applicationInfo, entryError } from '../src/runtime/app-entry.ts'

test('Пакет сохраняет имя и значок без точки входа', () => {
  const source = {
    'manifest.json': '{"title":"Тест","icon":"notes"}',
    'main.js': 'export default () => {}',
    'index.html': '<p>Тест</p>',
  }
  const info = applicationInfo('demo.app', (name) => source[name])
  assert.equal(info.title, 'Тест')
  assert.equal(info.icon, 'notes')
  assert.match(info.error, /У программы нет точки входа/)
  for (const manifest of [undefined, '{', 'null', '{}']) {
    const info = applicationInfo('demo.app', () => manifest)
    assert.equal(info.title, 'demo')
    assert.match(info.error, /У программы нет точки входа/)
  }
})

test('Исполняется только явно объявленный непустой файл внутри пакета', () => {
  const source = { 'src/index.mjs': 'export default function(){}', 'index.html': 'ok', 'empty.js': '  ' }
  const read = (name) => source[name]
  assert.equal(entryError({ main: 'src/index.mjs' }, read), undefined)
  assert.equal(entryError({ entry: 'index.html' }, read), undefined)
  for (const main of ['absent.js', 'empty.js', 'index.html', false, null, '']) {
    assert.match(entryError({ main }, read), /нет точки входа/)
  }
  for (const spec of [
    { main: '../test.js' },
    { main: '/main.js' },
    { main: 'folder//x.js' },
    { entry: 'run.js' },
    { main: 'view.js', entry: 'index.html' },
    { service: true, main: 'main.js' },
    { shell: true, main: 'main.js' },
  ]) {
    assert.match(
      entryError(spec, () => assert.fail('Недопустимый путь не должен читаться')),
      /нет точки входа/,
    )
  }
})
