import type { Listen } from '../desktop/windows.ts'
import { disk, canonical } from '../filesystem/disk.ts'
import { playerFor, mediaType } from '../filesystem/file-types.ts'
import { filePicker } from 'app:files'
import './media.css'
import { render } from 'preact'
import { Button } from '../sdk/ui.tsx'
import { Film, Music2, Play, Pause, X } from 'lucide'
import { $ } from 'std:dom'
import { emit, on } from 'std:events'
import { read, save } from 'std:storage'
import { notify } from 'app:panel'

import { library } from '../filesystem/storage.ts'
type Item = { title: string; lesson?: string; duration?: string } & (
  | { local?: false; path?: never; src: string }
  | { local: true; id: string; path: string; src?: never }
  | { local: true; id: string; path?: never; src: string }
)
type LocalRecord = { id: string } & ({ path: string } | { file: File })
function localItem(record: LocalRecord): Item {
  const { id } = record
  if ('path' in record)
    return {
      id,
      path: record.path,
      title: record.path.slice(record.path.lastIndexOf('/') + 1),
      local: true,
    }
  return { id, title: record.file.name, src: URL.createObjectURL(record.file), local: true }
}
let muted = read('muted', false)
on('mute', (value) => (muted = value))
export function time(t: number) {
  if (!Number.isFinite(t)) return '0:00'
  return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0')
}

export function playlist(
  el: HTMLElement,
  bar: HTMLElement,
  listen: Listen,
  tracks: string[][],
  selectItem: (item: Item, index: number) => void,
) {
  const media = $<HTMLMediaElement>('video,audio', el)
  const list = $('.playlist', el)
  const video = media.tagName === 'VIDEO'
  const key = video ? 'video' : 'music'
  const items: Item[] = tracks.map(([title, file, duration, lesson]) => ({
    title,
    src: '/media/' + file,
    duration,
    lesson,
  }))

  const life = new AbortController()
  const { signal } = life
  let index = 0
  let localMute = false
  media.muted = muted
  const volume = read(key + 'Volume', 1)
  media.volume = Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 1
  listen('mute', (value) => {
    if (value) localMute = media.muted
    media.muted = value || localMute
  })
  media.addEventListener(
    'volumechange',
    () => {
      if (muted && !media.muted) {
        media.muted = true
        notify('Включите звук на панели рабочего стола')
      }
      save(key + 'Volume', media.volume)
    },
    { signal },
  )
  function play() {
    if (signal.aborted) return
    media.play().catch((e) => {
      if (!signal.aborted && e.name !== 'AbortError') notify('Не удалось воспроизвести файл')
    })
  }
  function toggle() {
    if (media.paused) play()
    else media.pause()
  }
  function draw() {
    const focused = list.contains(document.activeElement)
      ? (document.activeElement as HTMLElement).dataset
      : null
    if (signal.aborted) return
    render(
      <>
        {items.map((item, i) => (
          <div class="track" key={item.local ? item.id : item.src}>
            <Button
              data-index={i}
              class={i === index ? 'selected' : ''}
              aria-pressed={i === index}
              title={item.title}
              icon={i === index ? (media.paused ? Play : Pause) : video ? Film : Music2}
              onClick={() => (i === index ? toggle() : select(i))}
            >
              <span>{item.title}</span>
              <small>{item.duration}</small>
            </Button>
            {item.local && (
              <Button
                data-remove={i}
                title="Убрать из очереди"
                aria-label={'Убрать из очереди: ' + item.title}
                icon={X}
                onClick={() => remove(i)}
              />
            )}
          </div>
        ))}
      </>,
      list,
    )
    if (focused && (focused.index != null || focused.remove != null)) {
      const row = list.children[Math.min(Number(focused.index ?? focused.remove), items.length - 1)]
      const target = focused.remove != null && row.querySelector<HTMLElement>('[data-remove]')
      ;(target || row.querySelector<HTMLElement>('[data-index]'))?.focus({ preventScroll: true })
    }
  }
  let revision = 0,
    playingURL: string | null
  async function select(i: number, auto = true, resumeAt = 0) {
    if (signal.aborted) return
    const token = ++revision
    index = (i + items.length) % items.length
    const item = items[index]
    if (playingURL) URL.revokeObjectURL(playingURL)
    playingURL = null
    if (item.path) {
      media.pause()
      media.removeAttribute('src')
      media.load()
    } else if (item.src) media.src = item.src
    if (!restoring) {
      save(key + 'Track', index)
      save(key + 'Position', { index, at: resumeAt })
    }
    selectItem(item, index)
    draw()
    $('.selected', list)?.scrollIntoView({ block: 'nearest' })
    if (item.path) {
      try {
        const data = await disk.readFile(item.path)
        if (token !== revision || signal.aborted || !el.isConnected) return
        playingURL = URL.createObjectURL(new Blob([data], { type: mediaType(item.path) }))
        media.src = playingURL
      } catch {
        if (token === revision) notify('Не удалось открыть ' + item.title)
        return
      }
    }
    if (resumeAt) media.currentTime = resumeAt
    if (auto) play()
    return true
  }
  function remove(i: number) {
    const item = items[i]
    if (!item?.local) return
    library.remove(item.id).catch(() => notify('Не удалось удалить файл из хранилища'))
    items.splice(i, 1)
    if (i === index) select(Math.min(i, items.length - 1), !media.paused)
    else {
      if (i < index) {
        index--
        save(key + 'Position', { index, at: media.currentTime })
      }
      if (!restoring) save(key + 'Track', index)
      draw()
    }
    if (item.src) URL.revokeObjectURL(item.src)
  }
  media.addEventListener(
    'ended',
    () => {
      if (!video || index + 1 < items.length) select(index + 1)
    },
    { signal },
  )
  media.addEventListener(
    'loadedmetadata',
    () => {
      items[index].duration = time(media.duration)
      draw()
    },
    { signal },
  )
  media.addEventListener('play', draw, { signal })
  media.addEventListener('pause', draw, { signal })
  async function openFile(input: string, auto = true) {
    const path = canonical(input)
    if (playerFor(path) !== key) return notify('Выберите ' + (video ? 'видеофайл' : 'аудиофайл'))
    await loaded
    if (signal.aborted || !el.isConnected) return
    const existing = items.findIndex((item) => item.path === path)
    if (existing >= 0) return select(existing, auto)
    const record = { path, id: key + '/' + Date.now() + '-' + crypto.randomUUID() }
    items.push(localItem(record))
    library.set(record.id, record).catch(() => notify('Не удалось сохранить очередь'))
    return select(items.length - 1, auto)
  }
  listen('move-entry', ({ from, to }) => {
    for (const item of items) {
      const old = canonical(from)
      if (!item.path || (item.path !== old && !item.path.startsWith(old + '/'))) continue
      item.path = canonical(to) + item.path.slice(old.length)
      item.title = item.path.split('/').pop()!
      library
        .set(item.id, { id: item.id, path: item.path })
        .catch(() => notify('Не удалось обновить очередь'))
      if (item === items[index]) selectItem(item, index)
    }
    draw()
  })
  const picker = filePicker(
    el,
    $<HTMLButtonElement>('[data-action=openMedia]', bar),
    (path) => emit('open-file', { path, app: key }),
    { signal, accept: (path) => !!path && playerFor(path) === key },
  )
  async function addFiles(files: Iterable<File>) {
    await loaded
    if (signal.aborted || !el.isConnected) return
    const first = items.length
    for (const f of files) {
      const id =
        key + '/' + Date.now() + '-' + String(items.length).padStart(6, '0') + '-' + crypto.randomUUID()
      const record = { id, file: f }
      try {
        await library.set(id, record)
      } catch {
        if (signal.aborted || !el.isConnected) return
        notify('Не удалось сохранить ' + f.name + '. Проверьте свободное место.')
        continue
      }
      if (signal.aborted || !el.isConnected) return
      items.push(localItem(record))
    }
    if (first < items.length) select(first)
  }
  el.parentElement?.addEventListener(
    'keydown',
    (e) => {
      if (
        (e.target as Element).closest('input,button,select,video') ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      )
        return
      if (e.code === 'Space') {
        e.preventDefault()
        toggle()
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault()
        media.currentTime = Math.max(0, media.currentTime + (e.key === 'ArrowRight' ? 5 : -5))
      }
    },
    { signal },
  )
  el.tabIndex = -1
  let restoring = true
  const track = read(key + 'Track', 0)
  const saved = Number.isSafeInteger(track) && track >= 0 ? track : 0
  const position = read<{ index: number; at: number } | null>(key + 'Position', null)
  const resume =
    position?.index === saved && Number.isFinite(position.at) && position.at > 0 ? position.at : 0
  select(saved < tracks.length ? saved : 0, false)
  restoring = false
  const loaded = library
    .list(key + '/')
    .then((records) => {
      if (signal.aborted || !el.isConnected) return
      items.push(...records.map(localItem))
      if (revision === 1 && saved >= tracks.length && items[saved] && media.paused)
        return select(saved, false, resume)
      else draw()
      if (revision === 1 && saved === index && media.paused && resume) media.currentTime = resume
    })
    .catch(() => {
      if (!signal.aborted) notify('Не удалось загрузить очередь')
    })
  media.addEventListener(
    'timeupdate',
    () => {
      if (el.isConnected && media.readyState >= HTMLMediaElement.HAVE_METADATA)
        save(key + 'Position', { index, at: media.ended ? 0 : media.currentTime })
    },
    { signal },
  )
  return {
    get muted() {
      return muted
    },
    toggle,
    step: (delta: number) => select(index + delta),
    lifecycle: {
      addFiles,
      openFile,
      commands: {
        play: () => media.play(),
        pause: () => media.pause(),
        open: picker.file,
        quick: picker.quick,
        toggle,
        previous: () => select(index - 1),
        next: () => select(index + 1),
      },
      focus: () => el.focus({ preventScroll: true }),
      close() {
        life.abort()
        render(null, list)
        revision++
        if (playingURL) URL.revokeObjectURL(playingURL)
        media.pause()
        media.removeAttribute('src')
        media.load()
        for (const item of items) if (item.local) if (item.src) URL.revokeObjectURL(item.src)
      },
    },
  }
}
