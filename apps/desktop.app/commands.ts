import { hideMenu } from './menu.ts'
import { desktop } from 'std:disk'
import { catalog } from 'std:catalog'
import { current, recent, capture, focusWindow, manage, type ShellWindow } from 'std:windows'
import { exportProject } from 'app:files'
import { create, newFolder, desktopDir } from 'std:workspace'
import type { OpenApp } from 'std:system'

export function commands(w: ShellWindow | undefined, open: OpenApp) {
  const app = w?.app.commands || {}
  const click = (name: string) => () =>
    w?.el.querySelector<HTMLElement>('[data-action="' + name + '"]')?.click()
  return {
    newWindow: () =>
      w
        ? open(catalog[w.id]?.multiple ? w.id : 'editor', false, true)
        : open('files', false, true).go(desktop),
    terminal: () => open('terminal', false, true),
    ...(!w
      ? {
          find: async () => {
            const explorer = open('files')
            await explorer.go(desktop)
            explorer.commands.find()
          },
        }
      : {}),
    ...(w?.id === 'help' ? { find: () => w.app.command?.('find') } : {}),
    newFile: () => create(w ? '' : desktopDir),
    newFolder: () => newFolder(w ? '' : desktopDir),
    open: () => open('editor').commands.open(),
    quick: () => open('editor').commands.quick(),
    folder: () => open('editor').commands.folder(),
    zip: () =>
      exportProject(
        !w ? desktopDir : w.id === 'files' ? '' : recent('editor')?.app.snapshot?.().base || '',
      ),
    close: () => w?.hide(true),
    closeTab: () => w?.hide(true),
    minimize: () => w?.hide(false),
    maximize: () => manage('max', w?.key),
    switchWindow: () => {
      const list = capture().filter((item) => !item.minimized)
      if (list.length) focusWindow(list[0].key)
    },
    click,
    ...app,
  }
}

export function shortcutsForWindow(open: OpenApp, signal: AbortSignal) {
  window.addEventListener(
    'keydown',
    (e) => {
      if (
        e.isComposing ||
        e.defaultPrevented ||
        (e.target as Element).closest?.('dialog,#menu:not([hidden])')
      )
        return
      const w = current()
      const c = commands(w, open)
      const mod = e.ctrlKey || e.metaKey
      let fn
      if (mod && !e.altKey) {
        if (e.code === 'KeyN') fn = c.newWindow
        if (e.code === 'KeyO') fn = e.shiftKey ? c.folder : c.open
        if (e.code === 'KeyP' && !e.shiftKey) fn = c.quick
        if (e.code === 'KeyS' && !e.shiftKey) fn = c.save
        if (e.code === 'KeyW') fn = e.shiftKey ? c.close : c.closeTab
        if (e.code === 'KeyT') fn = c.newTab
        if (e.ctrlKey && e.code === 'KeyH') fn = c.toggleHidden
        if (e.code === 'KeyL') fn = c.address
        if (e.code === 'KeyR') fn = c.reload
        if (e.code === 'KeyF') fn = c.find
        if (e.code === 'KeyB') fn = c.side
        if (e.code === 'Enter') fn = c.run
        if (e.code === 'Backquote') fn = c.terminal
        if (e.code === 'Tab' && c.nextTab) fn = () => c.nextTab?.(e.shiftKey ? -1 : 1)
        if (e.shiftKey && e.code === 'KeyE') fn = () => open('editor', false, true)
      } else if (e.altKey && !mod) {
        if (e.code === 'KeyN') fn = e.shiftKey ? c.newFile : c.newWindow
        if (e.code === 'KeyO') fn = e.shiftKey ? c.folder : c.open
        if (e.code === 'KeyT') fn = c.newTab
        if (e.code === 'KeyW') fn = e.shiftKey ? c.close : c.closeTab
        if (e.code === 'KeyL') fn = c.address
        if (e.code === 'ArrowLeft') fn = c.back
        if (e.code === 'ArrowRight') fn = c.forward
        if (e.code === 'ArrowUp') fn = c.up
        if (e.code === 'Backquote') fn = c.switchWindow
        if (
          w &&
          e.shiftKey &&
          innerWidth >= 850 &&
          ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code)
        ) {
          fn = () =>
            w.snap(
              { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'max', ArrowDown: null }[e.code] ??
                null,
            )
        }
      } else if (!mod && !e.altKey) {
        if (e.code === 'F5') fn = c.run || c.reload
        if (e.code === 'F12') fn = c.devtools
      }
      if (!fn) return
      e.preventDefault()
      e.stopPropagation()
      hideMenu()
      if (!e.repeat || e.code === 'Tab') fn()
    },
    { capture: true, signal },
  )
}
