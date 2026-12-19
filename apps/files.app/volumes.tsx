import { FolderHistory } from './history.ts'
import { render as mount, type VNode } from 'preact'
import { Icon, FileIcon, Glyph, AppIcon } from 'std:glyphs'
import type { Listen, RendererContext } from 'std:windows'
import { fileSelection } from './file-selection.ts'
import { playerFor, mediaType } from 'std:media'
import { linkAt, launchLink, parseLink, suffix } from './links.ts'
import {
  folderActions,
  fileSize,
  compareEntries,
  entryActions,
  pasteEntry,
  checkName,
  fileKey,
  groupActions,
  openAsset,
} from './file-actions.ts'
import { menuAt } from 'app:desktop'
import { ask, approve, details } from 'app:dialogs'
import { disk, home, pathOf, projectPath, protectedPath, canonical, root } from 'std:disk'
import { linux } from 'std:linux'
import { packageRoot, inPackages, userApplications } from 'std:volume'
import { readOnly } from 'std:lessons'
import { $, bind } from 'std:dom'
import { emit } from 'std:events'
import { notify } from 'app:panel'
import { programs, removeProgram } from 'std:packages'
import { catalog } from 'std:catalog'
import { applicationAt, applicationLink, runApplication } from 'std:bundles'
import { assets, files, problem, allFolders } from 'std:workspace'
import { downloadLink } from './downloads.ts'

import type { DiskEntry } from 'std:disk'
const personal = home + '/' + userApplications.slice(0, -1)
export function volumes(el: HTMLElement, bar: HTMLElement, listen: Listen, ctx: RendererContext) {
  const page = $('.volume', el),
    nav = $('.locations', el)
  const search = $<HTMLInputElement>('input', bar)
  const bundleDirs = new Set<string>()
  let objectUrl: string | null = null,
    watch: AbortController | undefined,
    timer: number | undefined,
    refresh: (() => Promise<void>) | undefined
  let status = ''
  const selection = fileSelection(
    () =>
      [...page.querySelectorAll<HTMLElement>('.volume-row[data-entry]')].filter(
        (row) => !row.firstElementChild?.matches(':disabled'),
      ),
    (count) => {
      const label = $('footer span', page)
      if (label) label.textContent = count ? 'Выбрано · ' + count : status
    },
  )
  function release() {
    const list = $('.list', page)
    if (list) mount(null, list)
    const media = $<HTMLMediaElement>('video, audio', page)
    if (media) {
      media.pause()
      media.removeAttribute('src')
      media.load()
    }
    mount(null, page)

    bundleDirs.clear()
    clearTimeout(timer)
    timer = refresh = undefined
    watch?.abort()
    watch = undefined
    if (objectUrl) URL.revokeObjectURL(objectUrl)
    objectUrl = null
  }
  let current: string,
    path = home,
    token = 0,
    intent = 0,
    dirty = false,
    draw = () => {},
    sort = ctx.read('sort', 'name'),
    grid = ctx.read('grid', false),
    hidden = ctx.read('hidden', false)
  const report = (err: unknown) => notify(err instanceof Error ? err.message : String(err))
  const leave = () =>
    !dirty || approve('Закрыть без сохранения?', 'Закрыть', 'Несохранённые изменения будут потеряны.')
  function view(id: string) {
    release()
    current = id
    dirty = false
    token++
    draw = () => {}
    search.disabled = false
    const active = [...nav.querySelectorAll<HTMLElement>(':scope > *')]
      .filter((b) => {
        const dir = b.dataset.place
        return (
          path === dir ||
          path.startsWith(dir + '/') ||
          (dir === packageRoot && (path === personal || path.startsWith(personal + '/')))
        )
      })
      .sort((a, b) => (b.dataset.place?.length || 0) - (a.dataset.place?.length || 0))[0]
    for (const b of nav.querySelectorAll<HTMLElement>(':scope > *'))
      b.setAttribute('aria-pressed', String(b === active || (!active && b.dataset.action === 'root')))
    ctx.save('location', path)
  }
  function layout(icons: boolean) {
    grid = icons
    ctx.save('grid', grid)
    page.classList.toggle('icons', grid)
  }
  function toggleHidden() {
    hidden = !hidden
    ctx.save('hidden', hidden)
    draw()
  }
  const history = new FolderHistory()
  const go = async (value: string) => {
    const request = ++intent
    if (!(await leave()) || request !== intent) return
    if (value === 'apps') value = packageRoot
    try {
      const input = value.replace(/^~(?=\/|$)/, home)
      return await browse(input.startsWith('/') ? input : root + '/' + input, 0, request)
    } catch (e) {
      report(e)
    }
  }
  async function browse(input: string, offset = 0, request = ++intent): Promise<void> {
    if (request !== intent || ctx.signal.aborted) return
    const next = canonical(input)
    if (next !== path) {
      search.value = ''
      selection.reset()
    }
    path = next
    history.visit(path, offset)
    const locked = readOnly(path)
    const restoreFocus = !!$('.list:focus-within', page)
    view('disk')
    const stamp = token
    mount(
      <>
        <form class="file-tools">
          <button
            type="button"
            data-action="previous"
            title="Назад"
            aria-label="Назад"
            disabled={!history.previous}
          >
            <Icon name="ArrowLeft" />
          </button>
          <button
            type="button"
            data-action="next"
            title="Вперёд"
            aria-label="Вперёд"
            disabled={!history.next}
          >
            <Icon name="ArrowRight" />
          </button>
          <button
            type="button"
            data-action="up"
            title="На уровень выше"
            aria-label="На уровень выше"
            disabled={path === '/'}
          >
            <Icon name="ArrowUp" />
          </button>
          <input aria-label="Путь" spellcheck={false} value={path} />
          {locked && (
            <span class="locked" title="Только чтение" aria-label="Только чтение">
              <Icon name="LockKeyhole" size={15} />
            </span>
          )}
        </form>
        <div class="list" tabIndex={0} data-destination={locked ? undefined : path} />
        <footer>
          <span role="status" />
          <select class="scope-select" aria-label="Сортировка" value={sort}>
            <option value="name">По имени</option>
            <option value="size">По размеру</option>
            <option value="type">По типу</option>
          </select>
        </footer>
      </>,
      page,
    )
    page.classList.toggle('icons', grid)
    const sorting = $<HTMLSelectElement>('select', page)
    sorting.value = sort
    sorting.onchange = () => {
      sort = sorting.value
      ctx.save('sort', sort)
      draw()
    }
    const inputPath = $<HTMLInputElement>('input', page)
    const list = $('.list', page)
    mount(<p>Загрузка…</p>, list)
    if (restoreFocus) list.focus({ preventScroll: true })
    list.onpointerdown = (e) => selection.background(e, list)
    list.onauxclick = (e) => {
      if (e.button !== 1) return
      const row = (e.target as Element).closest<HTMLElement>('[data-entry]')
      if (row?.querySelector('[data-action=cd]')) {
        e.preventDefault()
        emit('new-directory', row.dataset.entry)
      }
    }
    list.oncontextmenu = (e) => {
      const orphan = (e.target as Element).closest<HTMLElement>('[data-package]')
      if (orphan) {
        const id = orphan.dataset.package!
        return menuAt(e, [
          ['Открыть', () => emit('open', id), 'Play'],
          ['Убрать из меню', () => removeProgram(id), 'Trash2'],
        ])
      }
      const row = (e.target as Element).closest<HTMLElement>('[data-entry]')
      const paths = selection.context(row)
      if (paths.length > 1) return menuAt(e, groupActions(paths))
      if (row) {
        const target = row.dataset.entry!
        const dir = !!$<HTMLButtonElement>('[data-action=cd]', row)
        const app = dir ? applicationAt(target) : undefined
        const installed = app?.dir
          ? programs().find((item) => item.dir === app.dir && item.id === app.id)
          : undefined
        const relative = projectPath(target)
        const pin =
          installed?.id ||
          (app && !app.dir && !app.error && app.id && Object.hasOwn(catalog, app.id) && app.id)
        return menuAt(
          e,
          entryActions(target, dir, () => (dir ? browse(target) : show(target)), [
            ...(installed
              ? [['Убрать из меню', () => removeProgram(installed.id).catch(report), 'Trash2']]
              : []),
            ...(pin
              ? [['На рабочий стол', () => emit('pin', { app: pin }), 'Pin']]
              : relative && !relative.startsWith('Desktop/')
                ? [
                    [
                      'На рабочий стол',
                      () => emit('pin', dir ? { folder: relative + '/' } : { file: relative }),
                      'Pin',
                    ],
                  ]
                : []),
          ]),
        )
      }
      menuAt(
        e,
        folderActions(path, {
          newFile: () => create(false),
          newFolder: () => create(true),
          fetch: fetchFile,
        }),
      )
    }
    list.onkeydown = (e) => {
      const row = (e.target as Element).closest<HTMLElement>('[data-entry]')
      if (e.key === 'F10' && e.shiftKey) {
        e.preventDefault()
        const target = row || list
        const rect = target.getBoundingClientRect()
        target.dispatchEvent(
          new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            clientX: rect.left + 24,
            clientY: rect.top + 16,
          }),
        )
        return
      }
      if (
        grid &&
        !e.altKey &&
        !e.metaKey &&
        !e.ctrlKey &&
        ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)
      ) {
        const items = [...list.querySelectorAll('[data-entry]')].filter(
          (item) => !item.firstElementChild?.matches(':disabled'),
        )
        const columns = getComputedStyle(list).gridTemplateColumns.split(' ').length
        const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: columns, ArrowUp: -columns }[e.key] ?? 0
        const i = row ? items.indexOf(row) + delta : delta < 0 ? items.length - 1 : 0
        selection.move(items[i], e)
        e.preventDefault()
        return
      }
      if (selection.key(e, row)) return
      if (
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.isComposing &&
        e.key.length === 1 &&
        e.key.trim()
      ) {
        e.preventDefault()
        search.value = e.key
        search.focus()
        draw()
        return
      }
      if (e.key === 'Backspace') {
        e.preventDefault()
        $<HTMLButtonElement>('[data-action=up]', page).click()
      } else {
        const paths = selection.paths()
        const directory =
          paths.length === 1 &&
          !!list.querySelector('[data-entry="' + CSS.escape(String(paths[0])) + '"] [data-action=cd]')
        fileKey(e, paths, directory, path)
      }
    }
    $<HTMLFormElement>('form', page).onsubmit = (e) => {
      e.preventDefault()
      try {
        go(inputPath.value)
      } catch (e) {
        report(e)
      }
    }
    let items: DiskEntry[] | undefined,
      reading = false,
      pending = false
    const render = directoryRows(list)
    draw = () => {
      if (!items) return
      const q = search.value.toLowerCase().trim()
      const installed = new Map(programs().map((item) => [item.id, item]))
      bundleDirs.clear()
      const describe = (item: DiskEntry) => {
        const target = pathOf(path + '/' + item.name)
        const bundle = item.directory
          ? applicationAt(target)
          : applicationLink(linkAt(target)) || undefined
        if (bundle?.dir) bundleDirs.add(home + '/' + bundle.dir)
        return { ...item, bundle, display: bundle?.title }
      }
      let visible = items
        .filter((item) => hidden || !item.name.startsWith('.'))
        .map(describe)
        .filter(
          (item) => !q || [item.name, item.display].some((value) => value?.toLowerCase().includes(q)),
        )
      const base = projectPath(path)
      if (q && base !== null) {
        const prefix = base ? base + '/' : ''
        const children = [...allFolders(), ...files.keys(), ...assets.keys()]
        visible = children
          .filter(
            (key) =>
              key.startsWith(prefix) &&
              key !== prefix &&
              (hidden || !/(^|\/)\./.test(key.slice(prefix.length))) &&
              (key.slice(prefix.length).toLowerCase().includes(q) ||
                (key.endsWith('.app/') &&
                  applicationAt(home + '/' + key.slice(0, -1))
                    ?.title.toLowerCase()
                    .includes(q))),
          )
          .map((key) => ({
            name: key.slice(prefix.length).replace(/\/$/, ''),
            directory: key.endsWith('/'),
            file: !key.endsWith('/'),
            size: assets.get(key)?.size ?? (files.has(key) ? new Blob([files.get(key) ?? '']).size : 0),
          }))
          .map(describe)
      }
      visible.sort((a, b) => compareEntries(a, b, sort))
      status = (q ? 'Найдено · ' : 'Объектов · ') + visible.length
      const rows: VNode[] = []
      for (const { name, directory, file, size: n, mode, link: symlink, bundle } of visible) {
        const target = pathOf(path + '/' + name)
        const local = !protectedPath(target)
        const link = linkAt(target)
        const label = bundle?.title || (link ? name.slice(0, -suffix.length) : name)
        const info = bundle
          ? bundle.role ||
            (bundle.error
              ? 'Нет точки входа'
              : bundle.dir && bundle.id && installed.get(bundle.id)?.dir === bundle.dir
                ? 'Установлено'
                : bundle.commands?.join(', '))
          : file
            ? fileSize(n)
            : ''
        const rights = mode == null ? '' : ' · Права ' + (mode & 511).toString(8)
        rows.push(
          <div
            key={target}
            class={bundle ? 'volume-row bundle' : 'volume-row'}
            draggable={local || readOnly(target) || (file && !symlink)}
            data-entry={target}
            data-destination={directory && !readOnly(target) ? target : undefined}
          >
            <button
              title={target + rights}
              data-action={directory ? 'cd' : 'read'}
              disabled={!file && !directory}
            >
              {bundle ? (
                <Glyph name={bundle.icon ?? 'apps'} />
              ) : directory ? (
                <Icon name={name.endsWith('.app') ? 'PanelsTopLeft' : 'Folder'} />
              ) : link?.app && Object.hasOwn(catalog, link.app) ? (
                <AppIcon id={link.app} />
              ) : (
                <FileIcon name={label} />
              )}
              <span>
                {label}
                {symlink || link ? ' ↗' : ''}
              </span>
              <small>{info || ''}</small>
            </button>
          </div>,
        )
      }
      if (path === personal && !q) {
        for (const { id, dir, title } of installed.values()) {
          if (
            dir.startsWith(userApplications) &&
            applicationAt(home + '/' + dir.slice(0, -1))?.id === id
          )
            continue
          rows.push(
            <div key={id} class="volume-row" data-package={id}>
              <button data-action="launch">
                <AppIcon id={id} />
                <span>{title}</span>
                <small>Без исходников</small>
              </button>
            </div>,
          )
        }
      }
      if (!rows.length) rows.push(<p>{q ? 'Ничего не найдено' : 'Папка пуста'}</p>)
      render(rows)
      selection.sync()
    }
    const active = () => stamp === token && !ctx.signal.aborted
    refresh = async () => {
      if (reading) {
        pending = true
        return
      }
      reading = true
      try {
        const next = await disk.list(path)
        if (!active()) return
        items = next
        draw()
        if (!locked && !inHome() && linux && !watch) {
          const controller = (watch = new AbortController())
          const disconnected = () => {
            if (controller.signal.aborted) return
            watch = undefined
            schedule(1500)
          }
          linux.watch(path, schedule, controller.signal).then(disconnected, disconnected)
        }
      } catch (error) {
        if (!active()) return
        if (
          items &&
          path !== '/' &&
          ((error instanceof Error && 'code' in error && error.code === 'ENOENT') ||
            /No such file or directory/.test(error instanceof Error ? error.message : String(error)))
        )
          return browse(path + '/..')
        items = undefined
        status = ''
        render([<p>{error instanceof Error ? error.message : String(error)}</p>])
        selection.sync()
      } finally {
        reading = false
        if (pending && active()) {
          pending = false
          schedule()
        }
      }
    }
    await refresh()
  }
  async function show(file: string, preview = false) {
    if (ctx.signal.aborted) return
    // A newer preview supersedes this read without invalidating the directory watcher.
    const request = ++intent
    const link = linkAt(file)
    if (link) return launchLink(link)
    if (!preview && inPackages(file)) return emit('open-file', { path: file, app: 'editor' })
    if (!preview && playerFor(file)) return emit('open-file', { path: file })
    const ext = (file.split('.').pop() ?? '').toLowerCase()
    const media: Record<string, string> = {
      png: 'image/png',
      gif: 'image/gif',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      avif: 'image/avif',
      webp: 'image/webp',
    }
    if (Object.hasOwn(media, ext) || playerFor(file)) {
      const data = await disk.readFile(file).catch((error) => {
        if (request === intent) throw error
      })
      if (!data || request !== intent) return
      view(current)
      search.disabled = true
      const type = mediaType(file) || media[ext]
      objectUrl = URL.createObjectURL(new Blob([data], { type }))
      const Preview = type.startsWith('image') ? 'img' : type.startsWith('audio') ? 'audio' : 'video'
      mount(
        <>
          <PreviewTools file={file} />
          <Preview
            class="local-preview"
            controls={Preview !== 'img'}
            src={objectUrl}
            onError={(e) => {
              if (e.currentTarget.isConnected) notify('Браузер не смог открыть этот формат')
            }}
          />
        </>,
        page,
      )
      return
    }
    const key = projectPath(file)
    if (key !== null) {
      if (assets.has(key)) return openAsset(file)
      const plain = ext === 'txt' || !file.split('/').pop()?.includes('.')
      if (!preview && !(plain && /^(Documents|Downloads)\//.test(key)))
        return emit('open-file', { path: file })
    }
    let text
    try {
      text = await disk.readFile(file, 'utf8')
    } catch (error) {
      if (request !== intent) return
      if (error instanceof TypeError)
        return details(
          file.split('/').pop() ?? file,
          'Двоичный файл. В контекстном меню выберите «Скачать».',
        )
      throw error
    }
    if (request !== intent) return
    if (file.endsWith(suffix)) {
      const shortcut = parseLink(text)
      if (shortcut) return launchLink(shortcut)
    }
    if (text.includes('\0'))
      return details(
        file.split('/').pop() ?? file,
        'Двоичный файл. В контекстном меню выберите «Скачать».',
      )
    view(current)
    mount(
      <>
        <PreviewTools file={file} writable={!readOnly(file)} />
        <textarea
          spellcheck={false}
          aria-label="Содержимое файла"
          readOnly={readOnly(file)}
          value={text}
        />
      </>,
      page,
    )
    search.disabled = true
    const area = $<HTMLTextAreaElement>('textarea', page)
    const save = $<HTMLButtonElement>('[data-action=write]', page)
    if (readOnly(file)) {
      area.focus()
      return
    }
    save.disabled = true
    area.oninput = () => {
      dirty = true
      save.disabled = false
    }
    area.onkeydown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
        e.preventDefault()
        save.click()
      }
    }
    save.onclick = async () => {
      const next = area.value
      save.disabled = true
      try {
        await disk.writeFile(file, next)
        if (area.isConnected) dirty = next !== area.value
        notify('Сохранено')
      } catch (e) {
        save.disabled = false
        report(e)
      }
    }
    area.focus()
  }
  async function create(dir: boolean) {
    if (!browsing() || readOnly(path)) return notify('Выберите папку с правом записи')
    const stamp = token
    const base = projectPath(path)
    const names = new Set((await disk.list(path)).map((row) => row.name))
    if (stamp !== token) return
    const name = await ask(dir ? 'Новая папка' : 'Новый файл', dir ? 'Новая папка' : 'script.js', {
      symbol: dir ? 'Folder' : 'FilePlus2',
      selectStem: !dir,
      validate: (value) =>
        base !== null
          ? problem((base ? base + '/' : '') + value)
          : checkName(value) || (names.has(value) ? 'Это имя уже занято' : ''),
    })
    if (!name || stamp !== token) return
    const target = pathOf(path + '/' + name)
    if (dir) await disk.mkdir(target)
    else await disk.writeFile(target, '', true)
    if (!dir && token === stamp) return show(target)
  }
  const entry = (b: HTMLElement) => b.closest<HTMLElement>('[data-entry]')!.dataset.entry!
  const id = (b: HTMLElement) => b.closest<HTMLElement>('[data-package]')!.dataset.package!
  nav.onclick = (e) => {
    const button = (e.target as Element).closest('button')
    if (!button) return
    if (e.shiftKey && button.dataset.place) return emit('new-directory', button.dataset.place)
    go(button.dataset.place || 'apps')
  }
  nav.oncontextmenu = (e) => {
    const target = (e.target as Element).closest<HTMLElement>('[data-place]')?.dataset.place
    if (target)
      menuAt(e, [
        ['Открыть', () => go(target), 'Folder'],
        ['Открыть в новом окне', () => emit('new-directory', target), 'PanelsTopLeft'],
        ...(inPackages(target)
          ? [['Терминал здесь', () => emit('terminal-directory', target), 'SquareTerminal']]
          : []),
        ...(!readOnly(target) && target !== '/' ? [pasteEntry(target)] : []),
      ])
  }
  function another() {
    emit('new-directory', path)
  }
  el.addEventListener('keydown', (e) => {
    if (
      !browsing() ||
      e.defaultPrevented ||
      (e.target as Element).closest('.list, input, textarea, select')
    )
      return
    if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyA' || e.code === 'KeyV')) {
      const list = $('.list', page)
      list.focus()
      list.onkeydown?.(e)
    }
  })
  search.oninput = () => draw()
  search.onkeydown = (e) => {
    if (e.key === 'Enter') $<HTMLButtonElement>('.volume-row button', page)?.click()
    if (e.key === 'ArrowDown' && !e.altKey) {
      e.preventDefault()
      selection.move($('.volume-row[data-entry]', page), e)
    }
    if (e.key === 'Escape') {
      search.value = ''
      draw()
      $('.list', page)?.focus()
    }
  }
  async function fetchFile() {
    const target = path
    if (!browsing()) return notify('Сначала откройте папку')
    if ((await downloadLink(target)) && path === target && browsing() && !ctx.signal.aborted) {
      search.value = ''
      await refresh?.()
    }
  }
  bind(page, {
    launch: (b, e) => {
      if (e.detail === 0 || e.detail === 2) emit('open', id(b))
    },
    cd: (b: HTMLElement, e) => {
      const target = entry(b)
      if (!selection.click(b.closest<HTMLElement>('[data-entry]')!, e)) return
      const app = applicationAt(target)
      if (app) return runApplication(target, app)
      return browse(target)
    },
    up: () => browse(path + '/..'),
    previous: () => history.previous && browse(history.previous, -1),
    next: () => history.next && browse(history.next, 1),
    back: async () => (await leave()) && browse(path),
    read: (b: HTMLElement, e) => {
      if (selection.click(b.closest<HTMLElement>('[data-entry]')!, e))
        return show(entry(b)).catch(report)
    },
  })
  const browsing = () => ['disk', 'desktop'].includes(current) && !!$<HTMLFormElement>('form', page)
  const inHome = () => path === home || path.startsWith(home + '/')
  function schedule(delay = 60) {
    if (!refresh || timer || ctx.signal.aborted) return
    timer = setTimeout(() => {
      timer = undefined
      refresh?.()
    }, delay)
  }
  listen('home-change', ({ paths }) => {
    if (!refresh || !inHome()) return
    const recursive = !!search.value.trim()
    const prefix = path + '/'
    // A symlink can lead to changes outside the displayed path. App metadata
    // also depends on the manifest and entry file inside the bundle.
    if (
      projectPath(path) === null ||
      paths.some((entry) => {
        if (entry === path || path.startsWith(entry + '/')) return true
        if (entry.includes('.app/')) {
          for (const dir of bundleDirs) if (entry.startsWith(dir)) return true
        }
        return entry.startsWith(prefix) && (recursive || !entry.includes('/', prefix.length))
      })
    )
      schedule()
  })
  listen('disk', () => {
    if (!inHome() && !readOnly(path) && !linux) schedule()
  })
  listen('linux', ({ state }) => {
    if (!refresh || inHome() || readOnly(path) || state === 'loading') return
    watch?.abort()
    watch = undefined
    schedule()
  })
  function moved({ from, to }: { from: string; to: string }) {
    if (path !== from && !path.startsWith(from + '/')) return
    const next = to + path.slice(from.length)
    history.replace(next)
    if (browsing()) browse(next)
    else path = next
  }
  listen('move-entry', moved)
  listen('rename', ({ path: from, next }) => moved({ from: root + '/' + from, to: root + '/' + next }))
  listen('programs', () => {
    if (browsing()) draw()
  })
  const savedPath = (value: string) => value.replace(/^\/(?:applications|packages)(?=\/|$)/, packageRoot)
  go(savedPath(ctx.read('location', home)))
  return {
    go,
    async previewFile(file: string) {
      const request = ++intent
      if (!(await leave()) || request !== intent) return
      await browse(pathOf(file + '/..'), 0, request)
      if (request === intent) await show(file, true)
    },
    description: () => path,
    snapshot: () => ({ path }),
    restore: (data: { path: string }) => go(savedPath(data.path)),
    commands: {
      personalApps: () => go(personal),
      up: () => $<HTMLButtonElement>('[data-action=up]', page)?.click(),
      toggleHidden,
      get hiddenFiles() {
        return hidden
      },
      get iconView() {
        return grid
      },
      icons: () => layout(true),
      list: () => layout(false),
      reload: () => refresh?.(),
      fetch: fetchFile,
      newWindow: another,
      find: () => search.select(),
      address: () => $<HTMLInputElement>('form input', page)?.select(),
      back: () => $<HTMLButtonElement>('[data-action=previous]', page)?.click(),
      forward: () => $<HTMLButtonElement>('[data-action=next]', page)?.click(),
      newFile: () => create(false).catch(report),
      newFolder: () => create(true).catch(report),
    },
    close() {
      intent++
      token++
      release()
    },
    beforeClose: leave,
    dropDirectory: () => (browsing() ? path : null),
  }
}

function PreviewTools({ file, writable }: { file: string; writable?: boolean }) {
  return (
    <div class="file-tools">
      <button data-action="back" title="Назад" aria-label="Назад">
        <Icon name="ArrowLeft" />
      </button>
      <span>{file.split('/').pop()}</span>
      {writable && (
        <button data-action="write" title="Сохранить">
          <Icon name="Check" />
          Сохранить
        </button>
      )}
    </div>
  )
}

// Keyed rows preserve selection and double-click targets during filesystem updates.
function directoryRows(list: HTMLElement) {
  return (rows: VNode[]) => {
    const focused = document.activeElement?.closest<HTMLElement>('[data-entry]')
    const restore = focused && list.contains(focused)
    const scroll = list.scrollTop
    mount(rows, list)
    if (restore && focused !== document.activeElement?.closest<HTMLElement>('[data-entry]'))
      (focused.isConnected ? focused.querySelector<HTMLElement>(':scope > *') || list : list).focus({
        preventScroll: true,
      })
    list.scrollTop = scroll
  }
}
