// The same file associations drive Explorer, the desktop and internal drops.
const types: Record<string, string | null> = {
  __proto__: null,
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  flac: 'audio/flac',
  opus: 'audio/ogg',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  ogv: 'video/ogg',
  mov: 'video/quicktime',
}
export const mediaType = (path: string) =>
  types[path.match(/\.([^./]+)$/)?.[1].toLowerCase() ?? ''] || ''
export function playerFor(path: string) {
  const type = mediaType(path)
  if (type.startsWith('audio/')) return 'music'
  if (type.startsWith('video/')) return 'video'
}

const images: Record<string, string | null> = {
  __proto__: null,
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
}
export const imageType = (path: string) =>
  images[path.match(/\.([^./]+)$/)?.[1].toLowerCase() ?? ''] || ''
