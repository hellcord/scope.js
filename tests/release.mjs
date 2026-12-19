import { spawnSync } from 'node:child_process'

// Check native ESM first, then use one production build throughout. Isolate browsers, service workers and timing measurements.
const suites = [
  'dev-api',
  'browser-perf',
  'desktop',
  'preferences',
  'timer',
  'session',
  'shell-ux',
  'files-ux',
  'file-selection',
  'editor-lsp',
  'editor-popups',
  'explorer',
  'file-watch',
  'media-ux',
  'runtime-ux',
  'windows',
  'file-routing',
  'packages',
  'app-runtime',
  'jsx',
  'window-api',
  'ui-controls',
  'linux-api',
  'inventory',
  'app-migration',
  'app-commands',
  'package-volume',
  'home',
  'static',
  'learning',
  'devtools',
  'node-recovery',
  'network',
]
const failures = []
for (const name of [...suites, 'linux']) {
  console.log('\n▶', name)
  const args = name === 'linux' ? ['test.mjs', '--linux'] : ['tests/' + name + '.mjs']
  const result = spawnSync(process.execPath, args, { stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) failures.push(name)
}
if (failures.length) {
  console.error('Ошибки в проверках', failures.join(', '))
  process.exitCode = 1
}
