import { homePlaces } from './places.ts'
import { nestedPrompt } from 'app:dialogs'
import { FolderHistory } from './history.ts'
import type { DiskEntry } from 'std:disk'
import { disk, home, pathOf } from 'std:disk'
import { checkName, compareEntries, fileSize } from './file-actions.ts'
import { render } from 'preact'
import { Icon, FileIcon } from 'std:glyphs'
import { $, action } from 'std:dom'
import { privateHome } from 'std:workspace'
import './file-dialog.css'

const places = [
  ...homePlaces,
  ['music', 'Музыка', 'Music2', home + '/Music'],
  ['videos', 'Видео', 'Film', home + '/Videos'],
]
const title = { open: 'Открыть файл', folder: 'Открыть папку', save: 'Сохранить как' }
const tool = (id: string, label: string, symbol: string, text = '') => (
  <button type="button" data-action={id} title={label} aria-label={label}>
    <Icon name={symbol} />
    {text && <span>{text}</span>}
  </button>
)
const inside = (path: string) => path === home || path.startsWith(home + '/')
const parent = (path: string) => path.slice(0, path.lastIndexOf('/'))

export type FileDialogMode = keyof typeof title
export interface FileDialogOptions {
  extensions?: string[]
  filter?: (path: string) => boolean
  name?: string
  directory?: string
  save?: (path: string) => Promise<string>
}
export async function fileDialog(
  mode: FileDialogMode,
  options: FileDialogOptions = {},
  signal?: AbortSignal,
  caller?: string,
) {
  const folder = mode === 'folder'
  const save = mode === 'save'
  const extensions = options.extensions?.map((ext) => '.' + ext.replace(/^\./, '').toLowerCase())
  const allowed = (path: string) =>
    (folder || !extensions?.length || extensions.some((ext) => path.toLowerCase().endsWith(ext))) &&
    (!options.filter || options.filter(path))
  const shortcuts = new Set(
    (await disk.list(home)).filter((row) => row.directory).map((row) => row.name),
  )
  if (signal?.aborted) return null
  const box = document.createElement('dialog')
  box.className = 'file-dialog'
  box.dataset.mode = mode
  box.setAttribute('aria-labelledby', 'file-dialog-title')
  render(
    <>
      <header>
        <Icon name={save ? 'FileText' : 'FolderOpen'} size={18} />
        <h2 id="file-dialog-title">
          {caller && caller + ' · '}
          {title[mode]}
        </h2>
        {tool('close', 'Закрыть', 'X')}
      </header>
      <div class="fd-toolbar">
        {tool('back', 'Назад', 'ArrowLeft')}
        {tool('forward', 'Вперёд', 'ArrowRight')}
        {tool('up', 'На уровень выше', 'ArrowUp')}
        <nav class="fd-path" aria-label="Текущая папка" />
        {tool('hidden', 'Скрытые файлы', 'Eye')}
        {tool('mkdir', 'Новая папка', 'FolderPlus', 'Новая папка')}
      </div>
      <div class="fd-browser">
        <nav class="fd-places" aria-label="Быстрый доступ">
          {places
            .filter(([, , , path]) => path === home || shortcuts.has(path.slice(home.length + 1)))
            .map(([id, label, symbol, path]) => (
              <button key={id} type="button" data-dir={path}>
                <Icon name={symbol} />
                {label}
              </button>
            ))}
        </nav>
        <div class="fd-entries" role="group" aria-label="Содержимое папки" />
      </div>
      <form noValidate>
        <label for="fd-name">{folder ? 'Папка' : 'Имя файла'}</label>
        <input
          id="fd-name"
          autoComplete="off"
          spellcheck={false}
          aria-describedby="fd-error"
          placeholder={folder ? 'Введите путь к папке' : 'Введите имя файла или путь'}
        />
        <div class="fd-actions">
          <span id="fd-error" role="alert" />
          <button type="button" data-action="cancel">
            Отмена
          </button>
          <button type="submit">{save ? 'Сохранить' : 'Открыть'}</button>
        </div>
      </form>
    </>,
    box,
  )
  const input = $<HTMLInputElement>('input', box)
  const list = $('.fd-entries', box)
  const crumbs = $('.fd-path', box)
  const error = $('#fd-error', box)
  const form = $<HTMLFormElement>('form', box)
  const history = new FolderHistory()
  let directory = '',
    hidden = false,
    busy = false,
    revision = 0
  input.value = options.name ?? ''

  function report(message = '') {
    error.textContent = message
    input.setAttribute('aria-invalid', String(!!message))
  }
  function draw(rows: DiskEntry[]) {
    const visible = rows
      .filter((item) => {
        if (!hidden && item.name.startsWith('.')) return false
        const path = directory + '/' + item.name
        if (privateHome(path.slice(home.length + 1))) return false
        return (
          (item.directory && (!folder || allowed(path))) ||
          (!folder && item.file && (save || allowed(path)))
        )
      })
      .sort((a, b) => compareEntries(a, b, 'name'))
    const focused =
      document.activeElement?.closest<HTMLButtonElement>('.fd-entries button')?.dataset.name
    render(
      visible.length ? (
        visible.map(({ name, directory: dir, size }) => (
          <button
            key={directory + '/' + name}
            type="button"
            data-name={name}
            data-kind={dir ? 'folder' : 'file'}
            tabIndex={-1}
            title={name}
            aria-description={dir ? undefined : fileSize(size ?? 0)}
          >
            {dir ? <Icon name="Folder" size={17} /> : <FileIcon name={name} />}
            <span>{name}</span>
            {dir ? (
              <Icon name="ChevronRight" size={13} />
            ) : (
              <small aria-hidden="true">{fileSize(size ?? 0)}</small>
            )}
          </button>
        ))
      ) : (
        <p>
          <Icon name="FolderOpen" size={30} />
          {!rows.length ? 'Папка пуста' : folder ? 'Нет вложенных папок' : 'Нет подходящих файлов'}
        </p>
      ),
      list,
    )
    for (const button of list.querySelectorAll('button')) button.tabIndex = -1
    const current =
      focused && [...list.querySelectorAll('button')].find((item) => item.dataset.name === focused)
    if (list.firstElementChild instanceof HTMLButtonElement)
      (current || list.firstElementChild).tabIndex = 0
    if (focused && current) current.focus()
  }
  async function go(path: string, offset = 0) {
    path = pathOf(path)
    if (!inside(path) || privateHome(path.slice(home.length + 1))) {
      report('Выберите папку внутри ' + home)
      return
    }
    const moving = path !== directory
    const token = ++revision
    let rows
    try {
      rows = await disk.list(path)
    } catch {
      if (token === revision) report('Не удалось открыть папку')
      return
    }
    if (token !== revision || signal?.aborted) return
    history.visit(path, offset)
    directory = path
    box.dataset.directory = path
    action(box, 'back').disabled = !history.previous
    action(box, 'forward').disabled = !history.next
    action(box, 'up').disabled = path === home
    action(box, 'hidden').setAttribute('aria-pressed', String(hidden))
    for (const b of box.querySelectorAll<HTMLButtonElement>('.fd-places button'))
      b.setAttribute('aria-current', b.dataset.dir === path ? 'location' : 'false')
    const parts = [home, ...path.slice(home.length).split('/').filter(Boolean)]
    render(
      parts.map((part, i) => (
        <>
          {i > 0 && <Icon name="ChevronRight" size={13} />}
          <button type="button" data-dir={parts.slice(0, i + 1).join('/')}>
            {part}
          </button>
        </>
      )),
      crumbs,
    )
    crumbs.scrollLeft = crumbs.scrollWidth
    if (folder) input.value = path
    else if (!save && moving) input.value = ''
    report()
    draw(rows)
    list.scrollTop = 0
    if (box.open && moving) {
      input.focus()
      input.select()
    }
  }
  async function mkdir() {
    const path = await nestedPrompt({
      signal,
      title: 'Новая папка',
      symbol: 'FolderPlus',
      value: 'Новая папка',
      accept: 'Создать',
      validate: checkName,
      async task(name) {
        const path = directory + '/' + name
        if (privateHome(path.slice(home.length + 1))) throw Error('Выберите другое имя')
        await disk.mkdir(path)
        return path
      },
    })
    if (path) await go(path)
    input.focus()
  }
  const start = options.directory || home
  await go(start)
  if (!directory) await go(home)
  return new Promise<string | null>((resolve) => {
    let refresh: ReturnType<typeof setTimeout> | undefined
    const resize = new ResizeObserver(() => {
      crumbs.scrollLeft = crumbs.scrollWidth
    })
    resize.observe(crumbs)
    const unsubscribe = disk.watch(home, ({ paths }) => {
      if (!paths.some((path) => parent(path) === directory || path === directory)) return
      clearTimeout(refresh)
      refresh = setTimeout(async () => {
        const token = revision
        const rows = await disk.list(directory).catch(() => null)
        if (!box.open || token !== revision) return
        if (rows) draw(rows)
        else go(home)
      }, 70)
    })
    const abort = () => finish(null)
    signal?.addEventListener('abort', abort)
    let finished = false
    function finish(value: string | null) {
      if (finished) return
      finished = true
      signal?.removeEventListener('abort', abort)
      clearTimeout(refresh)
      resize.disconnect()
      unsubscribe()
      box.close()
      revision++
      render(null, list)
      render(null, crumbs)
      render(null, box)
      box.remove()
      resolve(value)
    }
    if (signal?.aborted) return abort()
    function cancel() {
      if (!busy) finish(null)
    }
    form.onsubmit = async (e) => {
      e.preventDefault()
      if (busy) return
      const name = input.value.trim()
      if (!name) {
        report(folder ? 'Укажите папку' : 'Введите имя файла')
        input.focus()
        return
      }
      busy = true
      try {
        const raw =
          name === '~' || name.startsWith('~/')
            ? home + name.slice(1)
            : name.startsWith('/')
              ? name
              : directory + '/' + name
        const path = pathOf(raw)
        if (!inside(path) || privateHome(path.slice(home.length + 1)))
          throw Error('Выберите путь внутри ' + home)
        if (folder) {
          if (!allowed(path)) throw Error('Выберите другую папку')
          await disk.list(path).catch(() => {
            throw Error('Папка не найдена')
          })
          return finish(path)
        }
        const item =
          path === home
            ? { directory: true, file: false }
            : (await disk.list(parent(path)).catch(() => [])).find(
                (row) => row.name === path.split('/').pop(),
              )
        if (item?.directory) {
          input.value = save ? (options.name ?? '') : ''
          await go(path)
          input.focus()
          input.select()
          return
        }
        if (save) {
          if (name.endsWith('/')) throw Error('Введите имя файла')
          if (!allowed(path)) throw Error('Выберите файл подходящего типа')
          if (item) throw Error('Это имя уже занято')
          finish(options.save ? await options.save(path) : path)
        } else {
          if (!item?.file) throw Error('Файл не найден')
          if (!allowed(path)) throw Error('Выберите файл подходящего типа')
          finish(path)
        }
      } catch (err) {
        report(err instanceof Error ? err.message : String(err))
        input.focus()
      } finally {
        busy = false
      }
    }
    box.oncancel = (e) => {
      e.preventDefault()
      cancel()
    }
    input.oninput = () => {
      report()
      list.querySelector('.chosen')?.classList.remove('chosen')
    }
    list.addEventListener('focusin', (e) => {
      const row = (e.target as Element).closest('button')
      if (!row) return
      const previous = list.querySelector<HTMLElement>('[tabindex="0"]')
      if (previous) previous.tabIndex = -1
      row.tabIndex = 0
    })
    const actions: Record<string, () => void> = {
      close: cancel,
      cancel,
      back: () => history.previous && go(history.previous, -1),
      forward: () => history.next && go(history.next, 1),
      up: () => go(parent(directory)),
      mkdir,
      hidden: () => {
        hidden = !hidden
        go(directory)
      },
    }
    box.onclick = (event) => {
      const button = (event.target as Element).closest('button')
      if (!button || busy) return
      const { action, dir, kind, name } = button.dataset
      if (action) return actions[action]()
      if (dir) return go(dir)
      if (name && (kind === 'file' || kind === 'folder')) {
        report()
        if (kind === 'folder' && (event.detail === 2 || event.detail === 0))
          return go(directory + '/' + name)
        if (kind === 'file' || !save) input.value = name
        list.querySelector('.chosen')?.classList.remove('chosen')
        button.classList.add('chosen')
        if (event.detail === 2 || event.detail === 0) form.requestSubmit()
      }
    }
    box.onkeydown = (event) => {
      const { key, altKey, ctrlKey, metaKey, shiftKey } = event
      if (busy) return
      if (altKey && key === 'ArrowLeft') action(box, 'back').click()
      else if (altKey && key === 'ArrowRight') action(box, 'forward').click()
      else if ((altKey && key === 'ArrowUp') || (key === 'Backspace' && event.target !== input))
        action(box, 'up').click()
      else if ((ctrlKey || metaKey) && shiftKey && event.code === 'KeyN') mkdir()
      else if ((ctrlKey || metaKey) && event.code === 'KeyH') action(box, 'hidden').click()
      else if ((ctrlKey || metaKey) && (event.code === 'KeyL' || event.code === 'KeyS')) {
        input.focus()
        input.select()
      } else if ((key === 'Home' || key === 'End') && list.contains(event.target as Node)) {
        const row = key === 'Home' ? list.firstElementChild : list.lastElementChild
        if (row instanceof HTMLElement) row.focus()
      } else if (key === 'ArrowUp' || key === 'ArrowDown') {
        const rows = [...list.querySelectorAll('button')]
        if (!rows.length) return
        const i = rows.indexOf(document.activeElement as HTMLButtonElement)
        const next =
          i < 0
            ? key === 'ArrowDown'
              ? 0
              : rows.length - 1
            : Math.max(0, Math.min(rows.length - 1, i + (key === 'ArrowDown' ? 1 : -1)))
        rows[next].focus()
      } else return
      event.preventDefault()
    }
    document.body.append(box)
    box.showModal()
    crumbs.scrollLeft = crumbs.scrollWidth
    input.focus()
    input.select()
  })
}
