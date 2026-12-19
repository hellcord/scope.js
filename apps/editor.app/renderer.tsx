import { render } from 'preact'
import { createPortal } from 'preact/compat'
import { useLayoutEffect } from 'preact/hooks'
import { Icon, FileIcon } from 'std:glyphs'
import type { Listen, RendererContext, SystemWindow } from 'std:windows'
import {
  absolute as fullPath,
  restoreDocuments,
  pruneDocuments,
  textOf,
  hasDocument,
  editDocument,
  saveDocument,
  downloadDocument,
} from './documents.ts'
import { detachable } from 'std:tabs'
import { menuAt } from 'app:desktop'
import { disk, home, protectedPath } from 'std:disk'
import { filePicker, openWith, rename } from 'app:files'
import { draftKey, saveDraft, confirmDiscard } from './drafts.ts'
import './editor.css'
import { inPackages } from 'std:volume'
import { projectPackage } from 'std:packages'
import { createCode, type SavedView } from './monaco.ts'
import { activate, isJS, files, folders, assets } from 'std:workspace'
import { $, bind, action } from 'std:dom'
import { emit } from 'std:events'
import { notify } from 'app:panel'
import { fileList } from './tree.tsx'
import { runTarget } from 'std:project'
type Draft = { text: string; directory: string }
type EditorSnapshot = {
  tabs: string[]
  preview?: string
  path: string
  base: string | null
  mode: string
  side: boolean
  drafts?: Array<[string, Draft]>
}
export type Controller = ReturnType<typeof setupEditor>

export default function Editor({ root, bar, listen, ctx, controls }: SystemWindow) {
  useLayoutEffect(() => {
    const { close, ...controller } = setupEditor(root, bar, listen, ctx)
    Object.assign(controls, controller)
    return close
  }, [])
  return (
    <>
      {createPortal(
        <button data-action="side" title="Проводник" aria-label="Проводник">
          <Icon name="PanelLeft" size={17} />
        </button>,
        $('.tools', bar),
      )}
      {createPortal(
        <button data-action="install" title="Установить приложение" aria-label="Установить приложение">
          <Icon name="Download" />
        </button>,
        $('.end', bar),
      )}
      <div class="work">
        <aside hidden>
          <div class="folder-head">
            <span />
            <button data-action="create-file" title="Новый файл" aria-label="Новый файл">
              <Icon name="FilePlus2" size={15} />
            </button>
            <button data-action="create-folder" title="Новая папка" aria-label="Новая папка">
              <Icon name="FolderPlus" />
            </button>
          </div>
          <div class="list" />
        </aside>
        <div class="writing">
          <div class="tabs" />
          <div class="code" />
          <div class="editor-empty">
            <div>
              <button data-action="open" title="Открыть файл">
                <Icon name="FileText" />
                Открыть файл
              </button>
              <button data-action="new" title="Новый файл">
                <Icon name="FilePlus2" />
                Новый файл
              </button>
              <button data-action="folder" title="Открыть папку">
                <Icon name="FolderOpen" />
                Открыть папку
              </button>
            </div>
            <small>Или перетащите файлы и папки сюда</small>
          </div>
        </div>
      </div>
      <footer>
        <button data-action="problems" title="Ошибки и предупреждения · F8" hidden />
        <button data-action="disconnect" title="Отключить языковой сервер" hidden>
          LSP
        </button>
        <span class="space" />
        <span class="position" />
        <span>UTF-8</span>
        <span class="lang" />
      </footer>
    </>
  )
}

function setupEditor(el: HTMLElement, bar: HTMLElement, listen: Listen, ctx: RendererContext) {
  const toggle = action(bar, 'side')
  const tabs = $('.tabs', el),
    side = $('aside', el)
  const cache = new Map<string, SavedView>()
  const saved = ctx.read<EditorSnapshot | null>('editor', null)
  const drafts = new Map<string, { text: string; directory: string }>(saved?.drafts)
  const exists = (path: string) => drafts.has(path) || hasDocument(path)
  const text = (path: string) => drafts.get(path)?.text ?? textOf(path)
  let opened = (saved?.tabs ?? []).filter(exists)
  let preview = saved?.preview
  let active = saved && opened.includes(saved.path) ? saved.path : opened[0]
  let mode = saved?.mode || 'auto'
  let base = saved?.base ?? null
  const picker = filePicker(el, null, openLooseFile, {
    signal: ctx.signal,
    pickFolder: openPath,
    directory: currentDirectory,
  })
  const tree = fileList($('.list', el), listen, openFromTree, ctx.signal)
  const folderName = $('.folder-head span', side)
  function directories() {
    if (base === null && el.dataset.mode === 'files') return
    if (base && !folders.has(base)) base = null
    el.dataset.mode = base === null ? 'files' : 'folder'
    toggle.hidden = base === null
    if (base === null) {
      delete side.dataset.destination
      tree.show(null, undefined)
      showTree(false)
      return
    }
    folderName.title = base ? home + '/' + base.slice(0, -1) : home
    side.dataset.destination = folderName.title
    folderName.textContent = base.split('/').at(-2) || 'Домашняя'
  }
  function activated() {
    activate(drafts.has(active) ? undefined : active, base ?? '')
    emit('root', base ?? '')
  }
  function snapshot() {
    return { tabs: [...opened], path: active, preview, base, mode, side: !side.hidden }
  }
  function persist() {
    ctx.save('editor', { ...snapshot(), drafts: [...drafts] })
  }
  function showTree(visible: boolean) {
    side.hidden = base === null || !visible
    toggle.classList.toggle('active', !side.hidden)
    toggle.setAttribute('aria-expanded', String(!side.hidden))
    persist()
  }
  function loose() {
    base = null
    directories()
    draw()
    if (ctx.isCurrent()) activated()
  }
  function openLooseFile(path: string) {
    if (base !== null) loose()
    openFromTree(path)
  }
  function openPath(path: string) {
    path = path.replace(/^(?:(?:~|\/home\/user)(?:\/|$)|\.\/)/, '')
    if (hasDocument(path)) return openFromTree(path)
    const dir = path === '.' || !path ? '' : path.replace(/\/$/, '') + '/'
    if (dir && !folders.has(dir)) return notify('Папка не найдена')
    base = dir
    directories()
    showTree(true)
    const paths = [...files.keys()].filter((p) => p.startsWith(dir))
    opened = opened.filter((p) => drafts.has(p) || p.startsWith(dir))
    let entry
    if (dir.endsWith('.app/')) {
      try {
        const manifest = JSON.parse(files.get(dir + 'manifest.json') ?? '{}')
        entry = paths.find((p) => p === dir + (manifest.main ?? manifest.entry))
      } catch {
        // An incomplete package is still editable.
      }
    }
    edit(
      opened.includes(active)
        ? active
        : entry || paths.find((p) => p === dir + 'index.html') || paths[0],
      false,
    )
  }
  listen('directory', ({ path, exists }) => {
    if (!exists && path === base) directories()
  })
  directories()
  showTree(saved?.side ?? base !== null)
  function destination(dir: string | false | undefined | null) {
    if (mode === 'auto' && dir) return { app: 'preview-package', path: dir }
    return runTarget(files, active, mode)
  }
  function updateLaunch() {
    const dir = active && !drafts.has(active) && projectPackage(active)
    action(bar, 'install').hidden = !dir
  }
  function draw() {
    pruneDocuments(ctx.key, opened)
    const visible = new Set(opened)
    if (preview && !visible.has(preview)) preview = undefined
    for (const path of cache.keys()) if (!visible.has(path)) cache.delete(path)
    view.prune(visible)
    persist()
    if (base !== null) tree.show(base, active)
    updateLaunch()
    $('.writing', el).classList.toggle('empty', !active)
    tabs.hidden = !opened.length
    $('footer', el).hidden = !active
    render(
      tabs.hidden ? null : (
        <>
          {opened.map((p) => (
            <button
              key={p}
              class={p === active ? 'selected' : ''}
              aria-pressed={p === active}
              data-path={p}
              data-preview={p === preview ? 'true' : undefined}
              title={
                drafts.has(p)
                  ? p.slice(2) + ' · Не сохранено'
                  : p === preview
                    ? p + ' · Предпросмотр, двойной щелчок для закрепления'
                    : p
              }
              data-draft={drafts.has(p)}
            >
              <FileIcon name={p} />
              <span>{p.split('/').pop()}</span>
              <i title="Закрыть файл">
                <Icon name="X" size={13} />
              </i>
            </button>
          ))}
          <button data-action="new" title="Новый файл" aria-label="Новый файл">
            <Icon name="Plus" />
          </button>
        </>
      ),
      tabs,
    )
    $('.selected', tabs)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    $('.lang', el).textContent = /\.[jt]sx$/i.test(active)
      ? active.slice(-3).toUpperCase()
      : view.language()
  }
  function currentDirectory() {
    const parent = active && !active.startsWith('/') ? active.slice(0, active.lastIndexOf('/') + 1) : ''
    const dir = base ?? parent
    return drafts.get(active)?.directory ?? (dir ? home + '/' + dir.slice(0, -1) : home)
  }
  function newFile() {
    const key = draftKey(opened)
    drafts.set(key, { text: '', directory: currentDirectory() })
    edit(key)
  }
  async function saveCurrent() {
    const key = active
    pinPreview(key)
    const draft = drafts.get(key)
    if (!draft) {
      if (view.commands.formatEnabled()) await view.commands.format()
      if (key === active && !ctx.signal.aborted) return saveDocument(key)
      return
    }
    const path = await saveDraft(key, draft)
    if (!path || ctx.signal.aborted || !drafts.has(key)) return
    const saved = view.snapshot(key) ?? cache.get(key)
    if (saved) cache.set(path, saved)
    opened = opened.map((p) => (p === key ? path : p))
    drafts.delete(key)
    cache.delete(key)
    if (active === key) edit(path)
    else draw()
    notify('Сохранено · ' + path)
    return path
  }
  async function launch(forceNode: boolean) {
    if (!active) return notify('Откройте файл для запуска')
    if (drafts.has(active)) {
      const path = await saveCurrent()
      if (!path || active !== path) return
    }
    if (inPackages(active) && !forceNode) return emit('run-bundle', active)
    if (active.startsWith('/')) return notify('Для запуска поместите файл в домашнюю папку')
    if (forceNode) return emit('node', active)
    const target = destination(projectPackage(active))
    emit(target.app, target.path)
  }
  const run = () => launch(false)
  const runNode = () => launch(true)
  const view = createCode(
    $('.code', el),
    ctx.key,
    ctx.signal,
    (value) => {
      if (!active) return
      pinPreview(active)
      const draft = drafts.get(active)
      if (draft) {
        draft.text = value
        persist()
      } else editDocument(active, value, ctx.key)
    },
    (line, column) => {
      $('.position', el).textContent = 'Стр. ' + line + ', ст. ' + column
    },
    (path) => openFromTree(path),
    (connected) => {
      action(el, 'disconnect').hidden = !connected
    },
    (count) => {
      const button = action(el, 'problems')
      button.hidden = !count
      button.textContent = '⚠ ' + count
      button.setAttribute('aria-label', 'Ошибки и предупреждения · ' + count)
    },
  )
  function pinPreview(path: string) {
    if (!preview || path !== preview) return
    preview = undefined
    draw()
  }
  function openFromTree(path: string, temporary = false) {
    if (assets.has(path)) return notify('В Editor можно открыть только текст')
    if (temporary && !opened.includes(path)) {
      const index = preview ? opened.indexOf(preview) : -1
      if (index >= 0) opened[index] = path
      preview = path
    } else if (!temporary && preview === path) preview = undefined
    edit(path, !temporary || el.clientWidth <= 520)
  }
  function edit(path: string, focus = true) {
    if (assets.has(path)) return notify('В Editor можно открыть только текст')
    active = path
    view.show(
      path,
      text(path) ?? '',
      !!path && path.startsWith('/') && disk.readOnly(path),
      cache.get(path),
    )
    cache.delete(path)
    if (ctx.isCurrent()) activated()
    if (path && !opened.includes(path)) opened.push(path)

    draw()

    if (focus) {
      if (el.clientWidth <= 520) showTree(false)
      view.focus()
    }
  }
  function close(path: string) {
    if (drafts.get(path)?.text)
      return Promise.resolve(confirmDiscard([drafts.get(path)])).then((ok) => {
        if (ok && !ctx.signal.aborted) removeTab(path)
      })
    removeTab(path)
  }
  function removeTab(path: string) {
    if (!path || !opened.includes(path)) return
    drafts.delete(path)
    cache.delete(path)
    const index = opened.indexOf(path)
    opened = opened.filter((p) => p !== path)
    if (active === path) edit(opened[index] || opened.at(-1) || '', false)
    else draw()
  }
  function detachTab(path: string | undefined, point?: { x: number; y: number }) {
    if (!path || !opened.includes(path)) return
    const saved = view.snapshot(path) ?? cache.get(path)
    ctx.detachTab({ path, saved, mode, draft: drafts.get(path) }, point)
    removeTab(path)
  }
  detachable(
    tabs,
    'button[data-path]',
    (button: HTMLElement, point: { x: number; y: number }) => detachTab(button.dataset.path, point),
    ctx.signal,
  )
  tabs.oncontextmenu = (e) => {
    const path = (e.target as Element).closest('button')?.dataset.path
    if (!path) return
    const absolute = fullPath(path)
    const actions = drafts.has(path)
      ? [
          [
            'Сохранить как…',
            () => {
              edit(path)
              return saveCurrent()
            },
            'FileText',
          ],
        ]
      : [
          [
            'Показать в Explorer',
            () => emit('open-directory', absolute.slice(0, absolute.lastIndexOf('/'))),
            'FolderOpen',
          ],
          ...openWith(absolute, undefined),
          ...(!protectedPath(absolute)
            ? [['Переименовать', () => rename(absolute, false), 'Pencil']]
            : []),
        ]
    menuAt(e, [
      ...(path === preview ? [['Закрепить вкладку', () => pinPreview(path), 'Pin']] : []),
      ...actions,
      null,
      ['Перенести вкладку в новое окно', () => detachTab(path), 'PanelsTopLeft'],
      ['Закрыть вкладку', () => close(path), 'X'],
      [
        'Закрыть другие вкладки',
        opened.length > 1
          ? async () => {
              const others = opened.filter((other) => other !== path)
              if (!(await confirmDiscard(others.map((other) => drafts.get(other))))) return
              if (ctx.signal.aborted) return
              edit(path)
              for (const other of others) removeTab(other)
            }
          : null,
        'PanelsTopLeft',
      ],
    ])
  }
  tabs.onkeydown = (e) => {
    const path = (e.target as Element).closest<HTMLButtonElement>('button[data-path]')?.dataset.path
    if (!path || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
    const index = opened.indexOf(path)
    const next = {
      ArrowLeft: Math.max(0, index - 1),
      ArrowRight: Math.min(opened.length - 1, index + 1),
      Home: 0,
      End: opened.length - 1,
    }[e.key]
    if (next === undefined) return
    e.preventDefault()
    tabs.querySelectorAll<HTMLButtonElement>('button[data-path]')[next]?.focus()
  }
  tabs.onauxclick = (e) => {
    const path = (e.target as Element).closest('button')?.dataset.path
    if (e.button === 1 && path) close(path)
  }
  tabs.onclick = (e) => {
    const path = (e.target as Element).closest('button')?.dataset.path
    if (!path) return
    if ((e.target as Element).closest('i')) return close(path)
    if (e.detail === 2) pinPreview(path)
    edit(path)
  }
  bind(bar, {
    install: () => emit('install-package', projectPackage(active)),
    side: () => showTree(!!side.hidden),
  })
  function choose(value?: string) {
    mode = value ?? 'auto'
    updateLaunch()
    persist()
  }
  function createInTree(directory: boolean) {
    if (base === null) return
    if (side.hidden) showTree(true)
    tree.create(directory, undefined)
  }
  bind(el, {
    problems: view.nextProblem,
    disconnect: view.commands.disconnectLsp,
    new: newFile,
    'create-file': () => createInTree(false),
    'create-folder': () => createInTree(true),
    open: picker.file,
    folder: picker.folder,
  })
  function movedFile({ path, next }: { path: string; next: string }) {
    const moved = (name: string) =>
      name === path || name?.startsWith(path + '/') ? next + name.slice(path.length) : name
    if ((!base || moved(base) === base) && !opened.some((name) => moved(name) !== name)) return
    for (const name of opened) {
      const nextName = moved(name)
      if (nextName === name) continue
      const saved = view.snapshot(name) ?? cache.get(name)
      if (saved) cache.set(nextName, saved)
      cache.delete(name)
    }
    if (base) base = moved(base)
    opened = opened.map(moved)
    if (preview) preview = moved(preview)
    directories()
    edit(moved(active), false)
  }
  listen('rename', movedFile)
  listen('document-moved', movedFile)
  function changed({ path, text, origin }: { path: string; text?: string; origin?: unknown }) {
    if (origin === ctx.key) return
    if (text === undefined) close(path)
    else view.update(path, text)
  }
  listen('file', changed)
  listen('document', changed)
  listen('settings', view.settings)
  edit(active, false)
  let restoreVersion = 0
  async function restoreExternal(data: EditorSnapshot | null) {
    if (!data) return
    const version = ++restoreVersion
    const missing = data?.tabs?.filter((path) => path.startsWith('/') && !hasDocument(path))
    if (!missing?.length) return
    const initial = active
    const initialBase = base
    const currentScene = () => !ctx.signal.aborted && version === restoreVersion && base === initialBase
    if (!(await restoreDocuments(missing, currentScene)) || !currentScene()) return
    // Keep newly opened tabs and respect tabs the user closed during the read.
    const current = new Set(opened)
    for (const path of missing) if (hasDocument(path)) current.add(path)
    opened = [...new Set([...data.tabs.filter((path) => current.has(path)), ...current])]
    if (initial === active && opened.includes(data.path)) edit(data.path, false)
    else draw()
  }
  restoreExternal(saved)
  return {
    edit,
    openFile: (path: string) => openFromTree(path),
    revealDirectory: tree.revealDirectory,
    acceptTab({
      path,
      saved,
      mode,
      draft,
    }: {
      path: string
      saved?: SavedView
      mode: string
      draft?: Draft
    }) {
      if (draft) drafts.set(path, draft)
      if (saved) cache.set(path, saved)
      choose(mode)
      edit(path)
    },
    activated,
    snapshot,
    description: () => (drafts.has(active) ? active.slice(2) : active || base),
    restore(data: EditorSnapshot) {
      base = data.base
      directories()
      opened = [...new Set([...data.tabs.filter(exists), ...drafts.keys()])]
      preview = data.preview
      edit(opened.includes(data.path) ? data.path : opened[0], false)
      choose(data.mode)
      showTree(data.side)
      restoreExternal(data)
    },
    commands: {
      ...view.commands,
      open: picker.file,
      quick: picker.quick,
      detachTab: () => detachTab(active),
      folder: picker.folder,
      get detach() {
        return base === null ? undefined : loose
      },
      newFile: () => (base === null ? newFile() : createInTree(false)),
      newFolder: () => createInTree(true),
      closeTab: () => (active ? close(active) : emit('control', ['close', ctx.key])),
      save: saveCurrent,
      download: async () => {
        const path = drafts.has(active) ? await saveCurrent() : active
        if (path) downloadDocument(path)
      },
      run,
      runNode,
      setRunMode: choose,
      get side() {
        return base === null ? undefined : () => showTree(!!side.hidden)
      },
      ast: () =>
        isJS(active) ? emit('ast', active) : notify('Откройте JavaScript-файл для анализа AST'),
      nextTab: (delta: number) => {
        if (opened.length) edit(opened[(opened.indexOf(active) + delta + opened.length) % opened.length])
      },
    },
    openPath,
    run,
    focus: () => {
      if (active) view.focus()
    },
    beforeClose: () => confirmDiscard(drafts.values()),
    close: () => {
      drafts.clear()
      opened = opened.filter(hasDocument)
      persist()
      pruneDocuments(ctx.key, [])
      render(null, tabs)
      view.destroy()
    },
    select({ start, end }: { start: number; end: number }) {
      view.select(start, end)
    },
    resize: view.resize,
  }
}
