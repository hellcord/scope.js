import type { Listen } from 'std:windows'
import { fileSelection, groupActions, copyPath, editActions, pasteEntry, fileKey } from 'app:files'
import { disk, root as mount } from 'std:disk'
import { menuAt } from 'app:desktop'
import { files, assets, folders, problem } from 'std:workspace'
import { render } from 'preact'
import { useState } from 'preact/hooks'
import { Icon, FileIcon } from 'std:glyphs'
import { $ } from 'std:dom'
import { fileTree } from 'std:project'

const absolute = (path?: string | null) => (path ? mount + '/' + path.replace(/\/$/, '') : mount)
const parent = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)

function NewEntry({ directory, depth }: { directory: boolean; depth: number }) {
  const [name, setName] = useState('')
  const label = directory ? 'Новая папка' : 'Новый файл'
  return (
    <form class="tree-create" data-kind={directory ? 'folder' : 'file'} style={{ '--level': depth }}>
      <span>{directory ? <Icon name="Folder" /> : <FileIcon name={name} />}</span>
      <input
        onInput={(e) => setName(e.currentTarget.value)}
        aria-label={label}
        placeholder={label}
        autoComplete="off"
        spellcheck={false}
      />
      <small role="alert" />
    </form>
  )
}

export function fileList(
  root: HTMLElement,
  listen: Listen,
  edit: (path: string, preview?: boolean) => void,
  signal: AbortSignal,
) {
  const folded = new Set(['examples/'])
  let base: string | null = null
  let selected: string | undefined
  const selection = fileSelection(() => [...root.querySelectorAll('[data-entry]')])
  let frame: number | undefined
  const folderButton = (dir: string) => $(`[data-dir="${CSS.escape(dir)}"]`, root)
  function reveal(path: string) {
    for (const dir of folded) if (path.startsWith(dir)) folded.delete(dir)
  }

  let creating: { target: string; directory: boolean } | null = null
  signal.addEventListener(
    'abort',
    () => {
      if (frame !== undefined) cancelAnimationFrame(frame)
      render(null, root)
    },
    { once: true },
  )

  function draw() {
    if (base === null || signal.aborted) return
    if (frame !== undefined) cancelAnimationFrame(frame)
    frame = undefined
    const tree = fileTree([...files.keys(), ...assets.keys(), ...folders], base)
    function drawLevel(
      node: ReturnType<typeof fileTree>,
      prefix: string,
      depth: number,
    ): import('preact').VNode[] {
      const rows = []
      if (creating?.target === prefix) {
        rows.push(<NewEntry key="create" depth={depth} directory={creating.directory} />)
      }
      for (const [name, child] of node.folders) {
        const dir = prefix + name + '/'
        const hide = folded.has(dir)
        rows.push(
          <div key={'dir:' + dir} class="tree-branch" data-destination={absolute(dir)}>
            <div class="folder-row" draggable data-entry={absolute(dir)} style={{ '--level': depth }}>
              <button class="folder" data-dir={dir} aria-expanded={!hide}>
                <Icon name={hide ? 'ChevronRight' : 'ChevronDown'} size={13} />
                <Icon name={hide ? 'Folder' : 'FolderOpen'} size={15} />
                <span>{name}</span>
              </button>
            </div>
            {!hide && drawLevel(child, dir, depth + 1)}
          </div>,
        )
      }
      for (const path of node.files)
        rows.push(
          <div
            key={'file:' + path}
            class="file"
            draggable
            data-entry={absolute(path)}
            data-path={path}
            style={{ '--level': depth }}
          >
            <button title={path}>
              <FileIcon name={path} />
              <span>{path.split('/').pop()}</span>
            </button>
          </div>,
        )
      return rows
    }
    const rows = drawLevel(tree, base, 0)
    render(rows.length ? rows : <p>Нет файлов</p>, root)
    selection.sync()
  }

  function create(directory: boolean, target?: string | null) {
    const [item] = selection.paths()
    const key = item?.slice(mount.length + 1)
    target ??= key ? (folders.has(key + '/') ? key + '/' : parent(key)) : base
    if (base === null || target === null || (target && !folders.has(target))) return
    if (creating) {
      creating = null
      draw()
    }
    reveal(target)
    creating = { target, directory }
    draw()
    const row = $<HTMLFormElement>('.tree-create', root)
    if (!row) {
      creating = null
      return
    }
    const input = $('input', row)
    const error = $('small', row)
    function validate(reason = '') {
      error.textContent = reason || ''
      input.setAttribute('aria-invalid', String(!!reason))
    }
    function cancel() {
      input.onblur = null
      creating = null
      draw()
    }
    input.addEventListener('input', () => validate())
    input.onkeydown = (event) => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      cancel()
    }
    input.onblur = () => {
      // Removing a focused field can itself fire blur before it is detached.
      queueMicrotask(() => {
        if (row.isConnected && !input.readOnly && document.activeElement !== input) cancel()
      })
    }
    row.onsubmit = async (event) => {
      event.preventDefault()
      if (input.readOnly) return
      const name = input.value.trim()
      const path = target + name
      const reason = !name
        ? 'Введите имя'
        : target && !folders.has(target)
          ? 'Папка больше не существует'
          : problem(path)
      if (reason) return validate(reason)
      input.readOnly = true
      try {
        if (directory) await disk.mkdir(absolute(path))
        else await disk.writeFile(absolute(path), '', true)
      } catch (err) {
        input.readOnly = false
        validate(err instanceof Error ? err.message : String(err))
        input.focus()
        return
      }
      if (!row.isConnected) return
      creating = null
      reveal(path + '/')
      selection.reset(absolute(path))
      draw()
      if (directory) folderButton(path + '/')?.focus()
      else edit(path)
    }
    input.focus()
    row.scrollIntoView({ block: 'nearest' })
  }

  function toggle(dir: string) {
    selection.reset(absolute(dir))
    if (folded.has(dir)) folded.delete(dir)
    else folded.add(dir)
    draw()
    folderButton(dir)?.focus({ preventScroll: true })
  }
  function entryAt(e: Event) {
    const row = (e.target as Element).closest<HTMLElement>('[data-entry]')
    const dir = row?.querySelector<HTMLElement>('[data-dir]')?.dataset.dir
    const path = row?.dataset.path
    return { dir, path, target: dir || (path ? parent(path) : base) }
  }
  root.tabIndex = 0
  root.onpointerdown = (e) => selection.background(e, root)
  root.onclick = (e) => {
    const row = (e.target as Element).closest<HTMLElement>('[data-entry]')
    if (!row) return
    const { dir, path } = entryAt(e)
    const open = selection.click(row, e)
    if (e.shiftKey || e.ctrlKey || e.metaKey) return
    if (dir) {
      if (e.detail !== 2) toggle(dir)
    } else if (path) {
      // The tree already selected this row. Keep its focus and double-tap state.
      selected = path
      edit(path, !open)
    }
  }
  root.onkeydown = (e) => {
    if ((e.target as Element).closest<HTMLElement>('.tree-create')) return
    const row = (e.target as Element).closest<HTMLElement>('[data-entry]')
    if (selection.key(e, row)) return
    const { dir, target } = entryAt(e)
    if (dir && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
      e.preventDefault()
      if (folded.has(dir) === (e.key === 'ArrowRight')) toggle(dir)
      return
    }
    const paths = selection.paths()
    fileKey(
      e,
      paths,
      paths.length === 1 && folders.has(paths[0].slice(mount.length + 1) + '/'),
      absolute(target),
    )
  }
  root.oncontextmenu = (e) => {
    if ((e.target as Element).closest<HTMLElement>('.tree-create')) return
    const paths = selection.context((e.target as Element).closest<HTMLElement>('[data-entry]'))
    if (paths.length > 1) return menuAt(e, groupActions(paths))
    const { dir, path, target } = entryAt(e)
    const createActions = [
      ['Новый файл', () => create(false, target), 'FilePlus2'],
      ['Новая папка', () => create(true, target), 'FolderPlus'],
    ]
    if (!dir && !path) return menuAt(e, [...createActions, null, pasteEntry(absolute(base))])
    const entry = absolute(dir || path)
    menuAt(e, [
      dir
        ? [
            folded.has(dir) ? 'Развернуть' : 'Свернуть',
            () => toggle(dir),
            folded.has(dir) ? 'ChevronRight' : 'ChevronDown',
          ]
        : ['Открыть', () => path && edit(path), 'FileText'],
      ...createActions,
      null,
      ...editActions(entry, !!dir, absolute(target)),
      copyPath(entry),
    ])
  }
  function schedule() {
    if (frame || signal.aborted || creating) return
    frame = requestAnimationFrame(() => {
      frame = undefined
      if (root.isConnected) draw()
    })
  }
  listen('home-change', ({ paths, source }) => {
    if (base === null || source === 'editor') return
    const prefix = mount + '/' + base
    if (paths.some((path) => path.startsWith(prefix))) schedule()
  })
  return {
    create,
    revealDirectory(path: string) {
      if (base === null || !path.startsWith(mount + '/')) return
      const dir = path.slice(mount.length + 1) + '/'
      if (dir.startsWith(base) && folded.delete(dir)) schedule()
    },
    show(dir: string | null, path?: string) {
      if (dir === null || path?.startsWith('/') || !path?.startsWith(dir)) path = undefined
      if (base === dir && path === selected && root.childElementCount) return
      creating = null
      base = dir
      selected = path
      selection.reset(path && absolute(path))
      if (base === null) return render(null, root)
      reveal(path || base)
      draw()
      $('.selected', root)?.scrollIntoView({ block: 'nearest' })
    },
  }
}
