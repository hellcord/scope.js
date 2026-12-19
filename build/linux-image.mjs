// Build in the ARM64 kernel used by the app. No Docker or host root.
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { createKernel, directBackend, fetchDistro } from 'unkernel/node'

const version = JSON.parse(await readFile('node_modules/unkernel/package.json')).version
const bunVersion = '1.4.5'
const integrity =
  'XCNc+WvvMAdNNb+OWTogpy+N9wm62fkVeEVLb6how0RZhW5LPi6c7BlkeVCuWps7XjEl2saFpHFa20/1E+PAHg=='
const dir = 'public/_linux'
const digest = (data) => createHash('sha256').update(data).digest('hex')
const key = digest(Buffer.concat([Buffer.from(version), await readFile(import.meta.filename)]))
await mkdir(dir, { recursive: true })
const old = await readFile(dir + '/image.json', 'utf8').then(JSON.parse, () => null)
if (
  old?.key === key &&
  !process.argv.includes('--refresh') &&
  (await readFile(dir + '/licenses.txt').then(
    () => true,
    () => false,
  )) &&
  (await readFile(dir + '/' + old.file).then(
    (bytes) => digest(bytes) === old.sha256,
    () => false,
  ))
)
  process.exit(0)

if (!WebAssembly.Suspending)
  throw Error('Для сборки образа нужен Node.js с WebAssembly JSPI. Используйте Node.js 26.')
async function download(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(180000) })
  if (!res.ok) throw Error('HTTP ' + res.status + ' · ' + url)
  return Buffer.from(await res.arrayBuffer())
}
console.log('Готовим Linux для Scope.js · Alpine ARM64 + Node.js + Bun + Python 3 + g++')
const source =
  'https://registry.npmjs.org/@oven/bun-linux-aarch64-musl/-/bun-linux-aarch64-musl-' +
  bunVersion +
  '.tgz'
const archive = await download(source)
if (createHash('sha512').update(archive).digest('base64') !== integrity)
  throw Error('Bun: SHA-512 mismatch')
const vm = await createKernel({
  distro: await fetchDistro('alpine'),
  memoryMiB: 1664,
  net: directBackend(),
})
async function run(script, opts = {}) {
  const r = await vm.exec('/bin/sh', ['-ec', script], { user: 'root', ...opts })
  if (r.stderr.length) console.log(String(r.stderr).slice(-1800))
  if (r.exitCode !== 0)
    throw Error(
      'Linux build ' +
        (r.signal ? 'signal ' + r.signal : 'exit ' + r.exitCode) +
        ' ' +
        String(r.stdout).slice(-750),
    )
  return r.stdout
}
try {
  console.log('Установка из подписанных репозиториев Alpine…')
  const nodeVersion = (
    await run(`
    cat /etc/kw-apk-lazy >> /etc/apk/repositories
    apk --no-progress --no-cache add erofs-utils >&2
    mkdir /tmp/root
    cp -a /run/kw-lower/kw/distro/. /tmp/root/
    cp /etc/apk/repositories /tmp/root/etc/apk/repositories
    cp /etc/resolv.conf /tmp/root/etc/resolv.conf
    apk --no-progress --no-cache --root /tmp/root add bash nodejs npm git curl ca-certificates python3 g++ musl-dev coreutils findutils >&2
    cd /tmp/root
    rm -f etc/kw-apk-lazy
    mkdir -p usr/local/bin
    ln -s ../../bin/python3 usr/local/bin/python
    : > etc/resolv.conf
    chroot . node --version
  `)
  ).trim()
  console.log('Node.js', nodeVersion, '· распаковка Bun')
  await run(
    'cd /tmp && tar xzf - package/bin/bun && mv package/bin/bun root/usr/local/bin/bun && chmod 755 root/usr/local/bin/bun && ln -s bun root/usr/local/bin/bunx',
    { input: archive },
  )
  if ((await run('chroot /tmp/root /usr/local/bin/bun --version')).trim() !== bunVersion)
    throw Error('Bun: version mismatch')
  const packages = await run('apk --root /tmp/root info -v')
  const npmVersion = packages.match(/^npm-([0-9.]+)-r/m)[1]
  const licenses = await Promise.all([
    ...[
      'unkernel/LICENSE',
      'unkernel/LICENSE-MIT',
      'unkernel/THIRD-PARTY.md',
      '@xterm/xterm/LICENSE',
      '@xterm/addon-fit/LICENSE',
    ].map(async (name) => name + '\n' + (await readFile('node_modules/' + name, 'utf8'))),
    download('https://raw.githubusercontent.com/oven-sh/bun/bun-v' + bunVersion + '/LICENSE.md').then(
      (text) => 'Bun ' + bunVersion + '\n' + text,
    ),
    download('https://raw.githubusercontent.com/nodejs/node/' + nodeVersion + '/LICENSE').then(
      (text) => 'Node.js ' + nodeVersion + '\n' + text,
    ),
    run("awk '/^P:/{name=substr($0,3)} /^L:/{print name,substr($0,3)}' /tmp/root/lib/apk/db/installed"),
    download('https://raw.githubusercontent.com/npm/cli/v' + npmVersion + '/LICENSE').then(
      (text) => 'npm ' + npmVersion + '\n' + text,
    ),
  ])
  console.log('Сборка EROFS')
  // The source tree and disk together exceed the size of /tmp. Use a separate tmpfs.
  await run(
    'mkfs.erofs --quiet -T 1735689600 -U 13241641-abf2-459b-843d-a76d78ace093 -L kwroot /dev/shm/linux.erofs /tmp/root',
  )
  const disk = await run('cat /dev/shm/linux.erofs', {
    encoding: 'buffer',
    maxBuffer: 640 * 1024 * 1024,
  })
  const bytes = gzipSync(disk, { level: 6 })
  const sha256 = digest(bytes)
  const file = 'scope-' + sha256.slice(0, 16) + '.bin'
  await writeFile(dir + '/' + file, bytes)
  await writeFile(dir + '/licenses.txt', licenses.join('\n\n'))
  await writeFile(
    dir + '/image.tmp',
    JSON.stringify(
      {
        key,
        file,
        sha256,
        size: bytes.length,
        diskSize: disk.length,
        version,
        bunVersion,
        nodeVersion,
        npmVersion,
        packages: packages.trim().split('\n'),
      },
      null,
      2,
    ),
  )
  await rename(dir + '/image.tmp', dir + '/image.json')
  if (old?.file && old.file !== file && /^scope-[a-f0-9]{16}\.(erofs|bin)$/.test(old.file))
    await rm(dir + '/' + old.file, { force: true })
  console.log(file, bytes.length)
} finally {
  vm.stop()
}
