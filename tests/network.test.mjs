import { test } from 'node:test'
import assert from 'node:assert/strict'
import { downloadName, downloadURL } from '../src/shared/network.ts'

test('Имя загрузки берётся из заголовка или последнего сегмента URL, без пути и параметров', () => {
  const url = downloadURL('https://example.org/reports/lesson%201.zip?x=3#file')
  assert.equal(downloadName(url), 'lesson 1.zip')
  assert.equal(downloadName(url, 'attachment; filename="../../old.txt"'), 'old.txt')
  assert.equal(downloadName(url, "attachment; filename=backup; filename*=UTF-8''%D1%8F.txt"), 'я.txt')
  assert.equal(downloadName(url, 'attachment; filename=".."'), 'download')
  assert.equal(downloadName(downloadURL('https://example.org/')), 'download')
})
test('Сетевые загрузки не читают локальные пути, встроенные учётные данные или код', () => {
  for (const name of [
    'file:///tmp/x',
    'javascript:alert(1)',
    'https://name:secret@example.com',
    '/file',
    'data:text/plain,abc',
  ])
    assert.throws(() => downloadURL(name))
})
