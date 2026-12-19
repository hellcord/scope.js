import appAPI from './build/app-api.js'
import linuxImage from './public/_linux/image.json' with { type: 'json' }
import program from './build/program.js'
import { transform } from 'sucrase'
import readonlyVolume from './build/readonly-volume.js'
import { gzipSync } from 'node:zlib'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import { rolldown } from 'rolldown'
import { createHash } from 'node:crypto'
import { cpSync, readdirSync, readFileSync, existsSync, statSync, unlinkSync } from 'node:fs'

// The guest has an opaque origin, so it needs a self-contained module.
function sandboxAgent() {
  return {
    name: 'scope-inspector-agent',
    resolveId(id) {
      if (id === 'virtual:scope-agent') return '\0scope-agent'
    },
    async load(id) {
      if (id !== '\0scope-agent') return
      const input = resolve('apps/browser.app/bridge.ts')
      this.addWatchFile(resolve('apps/browser.app/inspector-agent.ts'))
      this.addWatchFile(input)
      const bundle = await rolldown({
        input,
        platform: 'browser',
        moduleTypes: { '.css': 'text' },
        onLog(level, log, handler) {
          if (log.code !== 'EVAL') handler(level, log)
        },
      })
      try {
        const {
          output: [{ code }],
        } = await bundle.generate({ format: 'iife', minify: true })
        return 'export default ' + JSON.stringify(code)
      } finally {
        await bundle.close()
      }
    },
  }
}
// Only Chii's static Chromium frontend goes into the site. No Chii server runs.
function devtoolsAssets() {
  const pkg = JSON.parse(readFileSync('node_modules/chii/package.json', 'utf8'))
  const assets = '/_devtools/' + pkg.version
  const destination = 'public' + assets
  if (existsSync(destination + '/chobitsu-LICENSE.txt')) return assets
  cpSync('node_modules/chii/public/front_end', destination, { recursive: true })
  for (const name of ['chii', 'chobitsu'])
    cpSync('node_modules/' + name + '/LICENSE', destination + '/' + name + '-LICENSE.txt')
  return assets
}
const devtools = devtoolsAssets()
// One compressed download lets the first offline session open every panel.
// The unpacked static files are also available without a service worker.
function inspectorArchive() {
  const root = 'public' + devtools
  const files = {}
  for (const name of readdirSync(root, { recursive: true }).sort()) {
    const path = root + '/' + name
    if (!statSync(path).isFile()) continue
    files[devtools + '/' + name.split('\\').join('/')] = readFileSync(
      path,
      /\.(png|avif)$/.test(name) ? 'base64' : 'utf8',
    )
  }
  return gzipSync(JSON.stringify(files), { level: 6 })
}
const headers = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}
// Build-time only. The installed worker and the page identify the same release.
function release() {
  return {
    name: 'scope-release',
    apply: 'build',
    enforce: 'post',
    writeBundle({ dir }) {
      // Vite copies Finder metadata along with public assets on macOS.
      if (!dir || resolve(dir) !== resolve('dist')) return
      for (const file of readdirSync(dir, { recursive: true })) {
        if (file === '.DS_Store' || file.endsWith('/.DS_Store')) unlinkSync(resolve(dir, file))
      }
    },
    generateBundle(_, bundle) {
      const files = Object.keys(bundle)
        .filter((file) => !file.endsWith('.map'))
        .sort()
      const template =
        transform(readFileSync('src/boot/offline.worker.ts', 'utf8'), {
          transforms: ['typescript'],
          disableESTransforms: true,
        }).code +
        '\n' +
        readFileSync('public/registry-worker.js', 'utf8')
      const hash = createHash('sha256').update(template)
      for (const file of files) hash.update(file).update(bundle[file].code ?? bundle[file].source)
      const icons = ['/scope.svg', '/dusk.svg', '/waves.svg']
      for (const path of icons) hash.update(readFileSync('public' + path))
      const archive = inspectorArchive()
      hash.update(archive)
      const version = hash.digest('hex').slice(0, 16)
      const pack = '/assets/devtools-' + version + '.bin'
      this.emitFile({ type: 'asset', fileName: pack.slice(1), source: archive })
      const assets = ['/', pack, ...icons, ...files.map((name) => '/' + name)]
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: 'const release=' + JSON.stringify({ version, assets, devtools, pack }) + '\n' + template,
      })
    },
  }
}
const jsx = { runtime: 'automatic', importSource: 'preact' }
export default defineConfig({
  plugins: [
    {
      name: 'scope-sdk-source',
      enforce: 'pre',
      load(id) {
        if (!id.endsWith('.ts?sdk')) return
        const path = id.slice(0, -4)
        this.addWatchFile(path)
        const { code } = transform(readFileSync(path, 'utf8'), {
          transforms: ['typescript'],
          disableESTransforms: true,
        })
        return 'export default ' + JSON.stringify(code)
      },
    },
    appAPI(),
    program(),
    sandboxAgent(),
    readonlyVolume(),
    release(),
  ],
  resolve: { tsconfigPaths: true },
  oxc: { jsx },
  define: {
    __PREACT_MODULES__: JSON.stringify(
      Object.fromEntries(
        ['preact', 'preact/hooks', 'preact/jsx-runtime'].map((name) => [
          name,
          readFileSync(new URL(import.meta.resolve(name)), 'utf8'),
        ]),
      ),
    ),
    __LINUX_IMAGE__: JSON.stringify(linuxImage),
    __DEVTOOLS__: JSON.stringify(devtools),
  },
  server: { headers },
  preview: { headers },
  optimizeDeps: {
    entries: ['index.html'],
    exclude: ['unkernel'],
    include: ['sucrase'],
    rolldownOptions: { transform: { jsx } },
  },
})
