import { render } from 'preact'
import { Icon, FileIcon } from 'std:glyphs'
import { $ } from 'std:dom'
import { files, assets } from 'std:workspace'
import { home, projectPath } from 'std:disk'
import { openFile, openFolder } from './dialogs.ts'

export function filePicker(
  el: HTMLElement,
  trigger: HTMLElement | null,
  pick: (path: string) => void,
  {
    signal,
    pickFolder,
    directory,
    accept = (key) => files.has(key),
  }: {
    signal?: AbortSignal
    pickFolder?: (path: string) => void
    directory?: () => string
    accept?: (key: string) => boolean
  } = {},
) {
  async function file() {
    if (signal?.aborted) return
    hide(false)
    const path = await openFile({
      directory: directory?.(),
      filter: (path: string) => {
        const key = projectPath(path)
        return key !== null && accept(key)
      },
    })
    const key = path && projectPath(path)
    if (key && !signal?.aborted && el.isConnected) pick(key)
  }
  async function folder() {
    if (signal?.aborted) return
    hide(false)
    const path = await openFolder({
      directory: directory?.(),
      filter: (path: string) => projectPath(path) !== null,
    })
    if (path && !signal?.aborted && el.isConnected)
      pickFolder?.(path === home ? '.' : projectPath(path) + '/')
  }
  if (trigger) {
    trigger.setAttribute('aria-haspopup', 'dialog')
    trigger.addEventListener('click', file, { signal })
  }
  const root = el.ownerDocument.createElement('div')
  root.className = 'picker'
  root.hidden = true
  render(
    <>
      <label>
        <Icon name="Search" size={15} />
        <input placeholder="Имя или путь к файлу" aria-label="Быстрый поиск файла" autoComplete="off" />
      </label>
      <div />
    </>,
    root,
  )
  el.append(root)
  const input = $('input', root),
    list = $('div', root)
  signal?.addEventListener(
    'abort',
    () => {
      render(null, list)
      render(null, root)
      root.remove()
    },
    { once: true },
  )
  let index = 0,
    previous: Element | null
  function hide(restore = true) {
    if (root.hidden) return
    root.hidden = true
    if (restore && previous instanceof HTMLElement) previous.focus()
  }
  function choose(path?: string) {
    if (!path) return
    hide(false)
    pick(path)
  }
  function highlight(i: number) {
    const choices = list.querySelectorAll('button')
    if (!choices.length) return
    choices[index]?.classList.remove('selected')
    index = (i + choices.length) % choices.length
    choices[index].classList.add('selected')
    choices[index].scrollIntoView({ block: 'nearest' })
  }
  function draw() {
    const query = input.value.trim().toLowerCase()
    const paths = [...files.keys(), ...assets.keys()].filter(
      (p) => accept(p) && p.toLowerCase().includes(query),
    )
    render(
      paths.length ? (
        paths.map((path) => {
          const at = path.lastIndexOf('/') + 1
          return (
            <button key={path} data-file={path}>
              <FileIcon name={path} />
              <span>{path.slice(at)}</span>
              <small>{path.slice(0, at)}</small>
            </button>
          )
        })
      ) : (
        <p>Файл не найден</p>
      ),
      list,
    )
    $('.selected', list)?.classList.remove('selected')
    highlight(0)
  }
  function show() {
    if (signal?.aborted) return
    if (!root.hidden) return hide()
    previous = el.ownerDocument.activeElement
    root.hidden = false
    input.value = ''
    input.focus()
    draw()
  }
  input.oninput = draw
  input.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      highlight(index + (e.key === 'ArrowDown' ? 1 : -1))
    } else if (e.key === 'Enter') choose($('.selected', list)?.dataset.file)
  }
  list.onclick = (e) => choose((e.target as Element).closest('button')?.dataset.file)
  const owner = el.parentElement!
  owner.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && !root.hidden) {
        e.preventDefault()
        hide()
      }
      if ((e.metaKey || e.ctrlKey) && e.code === 'KeyP' && !e.altKey && !e.shiftKey) {
        e.preventDefault()
        show()
      }
    },
    { capture: true, signal },
  )
  owner.addEventListener(
    'pointerdown',
    (e) => {
      if (!root.contains(e.target as Node) && !trigger?.contains(e.target as Node)) hide(false)
    },
    { capture: true, signal },
  )
  root.addEventListener(
    'focusout',
    (e) => {
      if (
        !root.contains(e.relatedTarget as Node | null) &&
        !trigger?.contains(e.relatedTarget as Node | null)
      )
        hide(false)
    },
    { signal },
  )
  return { file, folder, quick: show }
}
