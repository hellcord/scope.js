import type { CommandsOption } from 'unkernel/web'
declare const __LINUX_IMAGE__: { file: string; diskSize: number; size: number; sha256: string }
type Progress = (message: string, percent?: number) => void
// The immutable system image is separate from the user's writable OPFS overlay.
// A local blob supports the SDK's range reads even offline on a static host.
const image = __LINUX_IMAGE__
export const gateway = import.meta.env.VITE_SCOPE_WISP?.trim()
const cacheName = 'scope-linux-images'
async function loadImage(status: Progress) {
  const url = '/_linux/' + image.file
  const cache = await caches.open(cacheName)
  // Large individual cache entries can fail even with sufficient site quota.
  const chunkSize = 64 * 1024 * 1024
  const keys = Array.from({ length: Math.ceil(image.diskSize / chunkSize) }, (_, i) =>
    new URL(url + '?part=' + i, location.origin).href,
  )
  const parts: Blob[] = []
  for (const key of keys) {
    const saved = await cache.match(key)
    if (!saved) break
    const part = await saved.blob()
    if (part.size !== Math.min(chunkSize, image.diskSize - parts.length * chunkSize)) break
    parts.push(part)
  }
  if (parts.length === keys.length) return new Blob(parts)
  parts.length = 0
  if (!navigator.onLine) throw Error('Для первой загрузки Linux подключитесь к сети.')
  status('Загрузка Linux · 0 %', 0)
  const response = await fetch(url, { cache: 'no-store' }).catch(() => {
    throw Error('Не удалось скачать образ Linux. Проверьте подключение к сети.')
  })
  if (!response.ok || !response.body)
    throw Error('Не удалось скачать образ Linux · HTTP ' + response.status)
  let received = 0,
    last = 0
  const bytes = await new Response(
    response.body.pipeThrough(
      new TransformStream({
        transform(chunk, stream) {
          received += chunk.length
          const pct = Math.min(100, Math.floor((100 * received) / image.size))
          if (pct !== last) status('Загрузка Linux · ' + pct + ' %', pct)
          last = pct
          stream.enqueue(chunk)
        },
      }),
    ),
  ).arrayBuffer()
  status('Проверка образа Linux…')
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  if (
    bytes.byteLength !== image.size ||
    Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('') !== image.sha256
  )
    throw Error('Образ Linux повреждён. Повторите загрузку.')
  status('Распаковка Linux…')
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  const blob = await new Response(stream).blob()
  if (blob.size !== image.diskSize) throw Error('Размер образа Linux не совпадает с манифестом.')
  try {
    for (const [i, key] of keys.entries()) {
      await cache.put(key, new Response(blob.slice(i * chunkSize, (i + 1) * chunkSize)))
    }
    for (const entry of await cache.keys())
      if (!keys.includes(entry.url)) await cache.delete(entry)
  } catch (error) {
    console.warn('Не удалось сохранить образ Linux для офлайн-запуска', error)
  }
  return blob
}

export async function startLinux(
  status: Progress,
  commands: CommandsOption,
  diskError: (error: Error) => void,
) {
  if (!('Suspending' in WebAssembly))
    throw Error('Linux требует WebAssembly JSPI. Обновите браузер или откройте Scope.js в Chrome ≥ 137.')
  if (!isSecureContext) throw Error('Для диска Linux нужен HTTPS или localhost.')
  const [{ createKernel }, blob] = await Promise.all([import('unkernel/web'), loadImage(status)])
  const url = URL.createObjectURL(blob)
  status('Запуск Linux…')
  try {
    const vm = await createKernel({
      worker: true,
      memoryMiB: 768,
      distro: { kind: 'http', url, ignoreValidator: true },
      disks: [{ kind: 'data', template: 'bundled', backend: 'opfs', name: 'scope-linux' }],
      // No public relay. HTTP inside the guest, HTTPS from the browser to npm.
      net: {
        kind: 'net',
        backend: {
          kind: 'wisp',
          servers: gateway || [],
          routes: gateway
            ? {}
            : {
                'npm.scope': 'https://registry.npmjs.org',
                'bun.scope': location.origin + '/_linux/bun',
              },
        },
      },
      commands,
      onDiskError: (_, error) => diskError(error instanceof Error ? error : Error(String(error))),
    })
    vm.exited.finally(() => URL.revokeObjectURL(url))
    return vm
  } catch (error) {
    URL.revokeObjectURL(url)
    if (/Access Handle|NoModificationAllowed|already open|locked/i.test(String(error)))
      throw new DOMException(
        'Диск Linux занят другой вкладкой Scope.js. Закройте её и повторите запуск.',
        'NoModificationAllowedError',
      )
    throw error
  }
}
