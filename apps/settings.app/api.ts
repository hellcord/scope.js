import { imageType } from 'std:media'
import { library, read, save } from 'std:storage'
import { emit } from 'std:events'

export const defaults = {
  paper: 'dusk',
  font: 16,
  accent: '#b49aff',
  light: false,
  noLabels: false,
  noDock: false,
  dockPins: null as string[] | null,
  dockSize: 29,
  dockAlign: 'center',
  showRunning: true,
  reduceMotion: false,
  showDate: true,
  showSeconds: false,
  plainPanels: false,
}
export function preferences(value: Partial<typeof defaults> | null, base = defaults) {
  const result = { ...base }
  for (const [key, fallback] of Object.entries(defaults) as [keyof typeof defaults, unknown][]) {
    const v = value?.[key]
    if (typeof fallback === 'boolean' && typeof v === 'boolean') Object.assign(result, { [key]: v })
  }
  if (['left', 'center', 'right'].includes(value?.dockAlign ?? '') && value?.dockAlign)
    result.dockAlign = value.dockAlign
  if (value?.dockPins === null) result.dockPins = null
  else if (Array.isArray(value?.dockPins))
    result.dockPins = [...new Set(value.dockPins.filter((id) => typeof id === 'string'))]
  const color = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)
  if (color(value?.accent)) result.accent = value.accent
  if (color(value?.paper) || (['dusk', 'waves', 'custom'].includes(value?.paper ?? '') && value?.paper))
    result.paper = value.paper
  for (const [key, min, max] of [
    ['font', 12, 30],
    ['dockSize', 20, 42],
  ] as const) {
    const n = value?.[key]
    if (typeof n === 'number' && Number.isInteger(n)) result[key] = Math.max(min, Math.min(max, n))
  }
  return result
}
export const prefs = preferences(read('prefs', {}))
export function saveDockPins(ids: string[]) {
  prefs.dockPins = [...ids]
  save('prefs', prefs)
  emit('dock-change')
}

let custom: string | undefined
function paperURL() {
  if (prefs.paper.startsWith('#')) return
  if (prefs.paper === 'custom') return custom || '/dusk.svg'
  return '/' + prefs.paper + '.svg'
}
export async function restorePaper() {
  const file = await library.get('paper').catch(() => null)
  if (file) custom = URL.createObjectURL(file)
  const url = paperURL()
  if (!url) return
  const image = new Image()
  image.src = url
  // A missing or slow wallpaper must not block access to the desktop.
  await Promise.race([
    image.decode().catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, 1500)),
  ])
}
export function apply() {
  const root = document.documentElement
  root.classList.toggle('light', prefs.light)
  const url = paperURL()
  root.style.setProperty('--paper', url ? 'url("' + url + '") center / cover' : prefs.paper)
  root.classList.toggle('no-labels', !!prefs.noLabels)
  root.classList.toggle('no-dock', !!prefs.noDock)
  root.classList.toggle('plain-panels', prefs.plainPanels)
  root.classList.toggle('reduce-motion', prefs.reduceMotion)
  root.dataset.dockAlign = prefs.dockAlign
  root.style.setProperty('--dock-size', prefs.dockSize + 'px')
  root.style.setProperty('--size', prefs.font + 'px')
  root.style.setProperty('--chosen-accent', prefs.accent)

  emit('settings')
  save('prefs', prefs)
}
export async function wallpaperFromDisk(path: string) {
  const type = imageType(path)
  if (!type) throw Error('Выберите изображение')
  // The Linux bridge reads theme settings before the filesystem is initialized.
  const { disk } = await import('std:disk')
  const bytes = await disk.readFile(path)
  return wallpaper(new Blob([bytes], { type }))
}
export async function wallpaper(file: Blob) {
  if (!file || !file.type.startsWith('image/')) return
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    await library.set('paper', file)
    if (custom) URL.revokeObjectURL(custom)
    custom = url
    prefs.paper = 'custom'
    apply()
  } catch {
    URL.revokeObjectURL(url)
    emit('notice', 'Не удалось сохранить обои')
  }
}
