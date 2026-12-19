import { shortcutLayer } from './shortcuts.tsx'
import { applicationAt, applicationLink, runApplication } from 'std:bundles'
import { desktop, disk, home } from 'std:disk'
import { internalDrop } from './drop.ts'
import {
  fileSelection,
  linkAt,
  launchLink,
  suffix,
  downloadLink,
  entryActions,
  folderActions,
  compareEntries,
  fileKey,
  groupActions,
  openAsset,
} from 'app:files'
import { getWindow } from 'std:windows'
import { names } from 'std:catalog'
import { $ } from 'std:dom'
import { on, emit } from 'std:events'
import { read, save } from 'std:storage'
import { notify } from 'app:panel'
import { menuAt as popup } from './menu.ts'
import {
  files,
  create,
  newFolder,
  desktopDir,
  assets,
  change,
  add as addFile,
  problem,
} from 'std:workspace'

type Point = { x: number; y: number }
type Link = { app?: string; file?: string; folder?: string }
export type Shortcut = Point & {
  path: string
  file?: string
  folder?: string
  link?: ReturnType<typeof linkAt> | null
}
export function shortcuts(signal: AbortSignal) {
  const stage = $('#stage')
  const legacyPins = read('pins', [
    { app: 'files', x: 18, y: 55 },
    { folder: 'examples/', x: 18, y: 145 },
    { app: 'scenes', x: 18, y: 235 },
  ])
  let entries: Shortcut[] = []
  const selection = fileSelection(() =>
    [...stage.querySelectorAll<HTMLElement>('.shortcut')].sort(
      (a, b) => a.offsetLeft - b.offsetLeft || a.offsetTop - b.offsetTop,
    ),
  )
  stage.addEventListener('pointerdown', (e) => selection.background(e, stage), { signal })
  let revision = 0
  const positions = new Map<string, Point>(read('desktopPositions', []))
  function persist() {
    save(
      'desktopPositions',
      entries.map(({ path, x, y }) => [path, { x, y }]),
    )
  }
  function position(x: number, y: number) {
    return {
      x: Math.min(Math.max(0, x), innerWidth - 80),
      y: Math.min(Math.max(30, y), innerHeight - 76),
    }
  }
  function slot(i: number) {
    const rows = Math.max(1, Math.floor((innerHeight - 115) / 90))
    return position(18 + 88 * Math.floor(i / rows), 55 + 90 * (i % rows))
  }
  function free(used: Point[]) {
    for (let i = 0; i < Math.max(150, used.length + 1); i++) {
      const point = slot(i)
      if (!used.some((p) => Math.abs(p.x - point.x) < 70 && Math.abs(p.y - point.y) < 65)) return point
    }
    return slot(used.length)
  }
  async function refresh(force = false) {
    const stamp = ++revision
    const list = await disk.list(desktop)
    if (signal.aborted || stamp !== revision) return
    const previous = new Map(entries.map((pin) => [pin.path, pin]))
    const paths = new Set(list.map((row) => desktop + '/' + row.name))
    if (
      !force &&
      entries.length === list.length &&
      list.every(({ name, directory }) => {
        const pin = previous.get(desktop + '/' + name)
        return pin && !!pin.folder === directory
      })
    )
      return
    const used = entries.filter((item) => paths.has(item.path))
    entries = list.map(({ name, directory }) => {
      const path = desktop + '/' + name
      const { x, y } = previous.get(path) || positions.get(path) || free(used)
      const pin = {
        path,
        link: directory ? null : linkAt(path),
        x,
        y,
        ...(directory ? { folder: desktopDir + name + '/' } : { file: desktopDir + name }),
      }
      used.push(pin)
      return pin
    })
    persist()
    draw()
  }
  function add(target: Link, point: Point | null = null, migrating = false) {
    const { app, file, folder } = target
    if (app && !Object.hasOwn(names, app)) return
    const name = (app ? names[app] : (file || folder)?.replace(/\/$/, '').split('/').pop())?.replaceAll(
      /[\\/\x00-\x1f]/g,
      '-',
    )
    if (!name) return
    const existing = entries.find(
      ({ link }) => link && link.app === app && link.file === file && link.folder === folder,
    )
    if (existing) return notify('Уже на рабочем столе')
    const data = JSON.stringify({ app, file, folder })
    let path = desktopDir + name + suffix
    for (let i = 2; problem(path); i++) {
      if (files.get(path) === data) return
      path = desktopDir + name + '-' + i + suffix
    }
    if (addFile(path, data)) {
      if (point) positions.set(home + '/' + path, { x: point.x, y: point.y })
      if (!migrating) notify('Ярлык «' + name + '» добавлен')
    }
  }
  for (const pin of legacyPins) add(pin, pin, true)
  if (legacyPins.length) save('pins', [])
  function launch(pin: Shortcut) {
    const app = pin.folder && applicationAt(pin.path)
    if (app) runApplication(pin.path, app)
    else if (pin.link) launchLink(pin.link)
    else if (pin.folder) emit('open-directory', pin.path)
    else if (pin.file && assets.has(pin.file)) openAsset(pin.path)
    else if (pin.file && files.has(pin.file)) emit('open-file', { path: pin.path })
    else notify('Файл больше не существует')
  }
  const showShortcuts = shortcutLayer(stage, signal)
  function draw() {
    showShortcuts(
      entries.map((pin) => {
        const name = pin.path.split('/').pop()!
        const bundle = pin.folder ? applicationAt(pin.path) : applicationLink(pin.link) || undefined
        const title = bundle?.title || (pin.link ? name.slice(0, -suffix.length) : name)
        return { pin, bundle, title, point: position(pin.x, pin.y) }
      }),
      bindShortcut,
    )
    selection.sync()
  }
  function bindShortcut(b: HTMLButtonElement, pin: Shortcut) {
    let moved = false
    b.onpointerdown = (e) => {
      if (e.button) return
      let group: (Point & { el: HTMLElement; pin: Shortcut })[] = []
      moved = false
      let destination: Element | null | undefined
      function clearTarget() {
        destination?.classList.remove('file-target')
        destination = null
      }
      b.setPointerCapture(e.pointerId)
      b.onpointermove = (ev) => {
        const dx = ev.clientX - e.clientX,
          dy = ev.clientY - e.clientY
        if (!moved && Math.hypot(dx, dy) < 4) return
        if (!moved) {
          moved = true
          const paths = new Set(selection.context(b))
          const pins = new Map(entries.map((item) => [item.path, item]))
          for (const el of stage.querySelectorAll<HTMLElement>('.shortcut')) {
            const path = el.dataset.entry
            const match = path && paths.has(path) && pins.get(path)
            if (match) group.push({ el, pin: match, x: el.offsetLeft, y: el.offsetTop })
          }
          document.body.classList.add('dragging')
          for (const { el } of group) el.classList.add('carrying')
        }
        clearTarget()
        destination = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-destination]')
        destination?.classList.add('file-target')
        let shiftX = dx,
          shiftY = dy
        for (const { x, y } of group) {
          const pt = position(x + shiftX, y + shiftY)
          shiftX = pt.x - x
          shiftY = pt.y - y
        }
        for (const { pin, el, x, y } of group) {
          pin.x = x + shiftX
          pin.y = y + shiftY
          el.style.left = pin.x + 'px'
          el.style.top = pin.y + 'px'
        }
      }
      b.onpointerup = (ev) => {
        if (!moved) return
        const target = document.elementFromPoint(ev.clientX, ev.clientY)
        const w = getWindow(target?.closest<HTMLElement>('[data-window]')?.dataset.window ?? '')
        if (!target || (!destination && !w)) return
        for (const { pin, el, x, y } of group) {
          Object.assign(pin, { x, y })
          el.style.left = x + 'px'
          el.style.top = y + 'px'
        }
        internalDrop(
          { path: pin.path, directory: !!pin.folder, paths: group.map(({ pin }) => pin.path) },
          w,
          target,
          ev.ctrlKey || ev.altKey,
        ).catch((err) => notify(err.message))
      }
      b.onlostpointercapture = () => {
        document.body.classList.remove('dragging')
        for (const { el } of group || []) el.classList.remove('carrying')
        clearTarget()
        b.onpointermove = null
        b.onpointerup = null
        persist()
      }
    }
    b.onclick = (e) => {
      if (moved && e.detail) return
      if (selection.click(b, e)) launch(pin)
    }
    b.oncontextmenu = (e) => {
      const paths = selection.context(b)
      if (paths.length > 1) return popup(e, groupActions(paths))
      popup(
        e,
        entryActions(
          pin.path,
          !!pin.folder,
          () => launch(pin),
          pin.folder
            ? [
                ['Новый файл', () => create(pin.folder), 'FilePlus2'],
                ['Новая папка', () => newFolder(pin.folder), 'Folder'],
              ]
            : [],
        ),
      )
    }
  }
  stage.addEventListener(
    'contextmenu',
    (e) => {
      if (e.target !== stage) return
      selection.context(null)
      const point = position(e.clientX - 20, e.clientY - 20)
      popup(e, [
        ...folderActions(desktop, {
          newFile: () => create(desktopDir),
          newFolder: () => newFolder(desktopDir),
          fetch: () => downloadLink(desktop),
        }),
        ['Открыть в Explorer', () => emit('open-directory', desktop), 'FolderOpen'],
        [
          'Сортировка',
          [
            ['По имени', 'name'],
            ['По размеру', 'size'],
            ['По типу', 'type'],
          ].map(([label, sort]) => [
            label,
            async () => {
              const list = (await disk.list(desktop)).sort((a, b) => compareEntries(a, b, sort))
              const byPath = new Map(entries.map((pin) => [pin.path, pin]))
              list.forEach((row, i) => {
                const pin = byPath.get(desktop + '/' + row.name)
                if (pin) Object.assign(pin, slot(i))
              })
              persist()
              draw()
            },
          ]),
          'PanelsTopLeft',
          '›',
        ],
        [
          'Добавить ярлык…',
          () =>
            popup(
              e,
              Object.entries(names)
                .filter(([id]) => id !== 'desktop' && !id.startsWith('draft_'))
                .map(([app, label]) => [label, () => add({ app }, point)]),
            ),
          'Plus',
        ],
        null,
        [
          'Упорядочить значки',
          () => {
            entries.forEach((pin, i) => Object.assign(pin, slot(i)))
            persist()
            draw()
          },
          'PanelsTopLeft',
        ],
        ['Оформление', () => emit('open', 'settings'), 'SlidersHorizontal'],
        ['Сцены для записи', () => emit('open', 'scenes'), 'Film'],
      ])
    },
    { signal },
  )
  on('pin', add, signal)
  on(
    'unpin-app',
    (id) => {
      for (const entry of entries)
        if (entry.file && entry.link?.app === id) change(entry.file, undefined, 'shortcut')
    },
    signal,
  )
  on('programs', draw, signal)
  on(
    'rename',
    ({ path, next }) => {
      for (const { file, link } of entries) {
        if (!link || !file) continue
        for (const key of ['file', 'folder'] as const) {
          const value = link[key]
          if (value === path || value?.startsWith(path + '/')) {
            link[key] = next + value.slice(path.length)
            if (files.has(file)) change(file, JSON.stringify(link), 'shortcut')
          }
        }
      }
      const original = entries.find((pin) => pin.path === home + '/' + path)
      if (original) positions.set(home + '/' + next, { x: original.x, y: original.y })
      refresh(true)
        .then(persist)
        .catch((err) => notify(err.message))
    },
    signal,
  )
  let timer: number | undefined
  function schedule({ path, source }: { path: string; source?: string }) {
    if (path.endsWith('.app/manifest.json')) return draw()
    if (!path.startsWith(desktopDir) || (source === 'editor' && !path.endsWith(suffix))) return
    clearTimeout(timer)
    timer = setTimeout(() => refresh(path.endsWith(suffix)).catch((err) => notify(err.message)), 20)
  }
  on('directory', schedule, signal)
  on('file', schedule, signal)
  on('asset', (path) => schedule({ path }), signal)
  document.addEventListener(
    'keydown',
    (e) => {
      if (
        e.defaultPrevented ||
        (e.target as Element).closest('dialog,.window,#menu:not([hidden])') ||
        document.querySelector('.window.focused')
      )
        return
      const row = (e.target as Element).closest('.shortcut')
      if (!row && e.target !== document.body && e.target !== stage) return
      if (selection.key(e, row, false)) return
      if (
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)
      ) {
        const nodes = [...stage.querySelectorAll<HTMLElement>('.shortcut')]
        const origin = (e.target as Element).closest<HTMLElement>('.shortcut')
        const vertical = ['ArrowUp', 'ArrowDown'].includes(e.key)
        const sign = ['ArrowUp', 'ArrowLeft'].includes(e.key) ? -1 : 1
        if (!origin) return
        const score = (node: HTMLElement) => {
          const dx = node.offsetLeft - origin.offsetLeft,
            dy = node.offsetTop - origin.offsetTop
          const forward = sign * (vertical ? dy : dx)
          return forward > 0 ? forward + 3 * Math.abs(vertical ? dx : dy) : Infinity
        }
        const next = origin
          ? nodes.filter((n) => Number.isFinite(score(n))).sort((a, b) => score(a) - score(b))[0]
          : nodes.at(-1)
        selection.move(next, e)
        e.preventDefault()
        return
      }
      if (e.key === 'F5') {
        e.preventDefault()
        refresh(true).catch((error) => notify(error.message))
      }
      const paths = selection.paths()
      fileKey(e, paths, !!entries.find((item) => item.path === paths[0])?.folder, desktop)
    },
    { signal },
  )
  window.addEventListener('resize', draw, { signal })
  refresh(true).catch((err) => notify(err.message))
}
