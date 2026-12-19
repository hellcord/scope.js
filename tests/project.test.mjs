import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runTarget, fileTree } from '../src/filesystem/project.ts'
import { catalog, pinnedApps } from '../src/runtime/catalog.ts'

const files = new Map([
  ['index.html', '<script src="main.js"></script>'],
  ['main.js', ''],
  ['lesson/index.html', '<script type="module" src="./src/demo.js?v=1"></script>'],
  ['lesson/src/demo.js', ''],
  ['lesson/src/main.js', ''],
  ['lesson/src/view.js', ''],
  ['lesson/src/view.html', ''],
  ['lesson/src/theme.css', ''],
  ['lesson-2/chapter.js', ''],
])
test('Автоматический запуск учитывает путь из HTML и соседние страницы', () => {
  for (const [path, page] of [
    ['main.js', 'index.html'],
    ['lesson/src/demo.js', 'lesson/index.html'],
    ['lesson/src/theme.css', 'lesson/index.html'],
    ['lesson/src/view.js', 'lesson/src/view.html'],
  ])
    assert.deepEqual(runTarget(files, path), { app: 'preview', path: page })
  assert.deepEqual(runTarget(files, 'lesson/src/main.js'), { app: 'node', path: 'lesson/src/main.js' })
})
test('Явный выбор среды имеет приоритет', () => {
  assert.deepEqual(runTarget(files, 'main.js', 'node'), { app: 'node', path: 'main.js' })
  assert.deepEqual(runTarget(files, 'lesson/src/main.js', 'web'), {
    app: 'preview',
    path: 'lesson/src/main.js',
  })
})
test('Проводник фильтрует вложенную папку без соседних деревьев', () => {
  const tree = fileTree(files.keys(), 'lesson/', '.js')
  assert.equal(tree.folders.size, 1)
  assert.deepEqual(tree.folders.get('src').files, [
    'lesson/src/demo.js',
    'lesson/src/main.js',
    'lesson/src/view.js',
  ])
  assert.deepEqual(tree.files, [])
})
test('Приложения имеют допустимое имя команды и начальную геометрию', () => {
  for (const [id, spec] of Object.entries(catalog)) {
    assert.match(id, /^[a-z][a-z0-9_]*$/)
    assert.ok(spec.shell || spec.size?.length === 2 || ['left', 'right'].includes(spec.slot))
  }
  assert.ok(pinnedApps.includes('editor') && pinnedApps.includes('browser'))
})

test('Автозапуск различает атрибуты HTML и сохраняет пробелы и спецсимволы в путях', () => {
  const page = 'урок #1 50%/index.html'
  const script = 'урок #1 50%/my app.js'
  const standalone = 'урок #1 50%/cli.js'
  const project = new Map([
    [page, '<script src="./my app.js?q=1#demo"></script><div data-src="cli.js"></div>'],
    [script, ''],
    [standalone, ''],
  ])
  assert.deepEqual(runTarget(project, script), { app: 'preview', path: page })
  assert.deepEqual(runTarget(project, standalone), { app: 'node', path: standalone })
})
