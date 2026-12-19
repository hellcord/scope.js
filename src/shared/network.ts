export function networkError(host: string) {
  return navigator.onLine === false
    ? 'Нет сети. Проверьте подключение.'
    : 'Нет ответа от ' +
        host +
        '. Проверьте адрес и соединение. Сервер может запрещать доступ из браузера (CORS).'
}

export function downloadURL(value: string) {
  let url
  try {
    url = new URL(value)
  } catch {
    throw Error('Введите полный адрес, включая https://')
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw Error('Нужна ссылка HTTP или HTTPS без логина и пароля.')
  return url
}

export function downloadName(url: Pick<URL, 'pathname'>, disposition = '') {
  const encoded = disposition.match(/(?:^|;)\s*filename\*\s*=\s*UTF-8'[^']*'([^;]+)/i)?.[1]
  const plain = disposition.match(/(?:^|;)\s*filename\s*=\s*(?:"([^"]+)"|([^;]+))/i)
  const name = encoded || plain?.[1] || plain?.[2] || url.pathname.split('/').pop()!
  let text = name || ''
  try {
    text = decodeURIComponent(text)
  } catch {}
  const leaf = text
    .split(/[\\/]/)
    .pop()!
    .replace(/[\x00-\x1f\x7f]/g, '')
    .trim()
  return !leaf || leaf === '.' || leaf === '..' ? 'download' : leaf
}

export async function fetchDownload(
  value: string,
  signal: AbortSignal,
  progress: (status: string) => void,
) {
  const url = downloadURL(value)
  progress('Подключение…')
  let result: Response
  try {
    result = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
  } catch {
    signal.throwIfAborted()
    throw Error(networkError(url.host))
  }
  if (!result.ok) throw Error(url.host + ' · HTTP ' + result.status)
  const total = Number(result.headers.get('content-length'))
  const name = downloadName(
    new URL(result.url || value),
    result.headers.get('content-disposition') || '',
  )
  if (!result.body) return { name, data: new Uint8Array() }
  let received = 0
  const stream = result.body.pipeThrough(
    new TransformStream({
      transform(chunk, controller) {
        received += chunk.byteLength
        progress(
          total && received <= total
            ? Math.floor((100 * received) / total) + ' %'
            : (received / 1048576).toFixed(1) + ' МБ',
        )
        controller.enqueue(chunk)
      },
    }),
  )
  return { name, data: new Uint8Array(await new Response(stream).arrayBuffer()) }
}
