import { menuItems, clear } from './shell.tsx'
import { $ } from 'std:dom'
import { notify } from 'app:panel'

export function menuAt(
  e: Pick<MouseEvent, 'preventDefault' | 'stopPropagation' | 'type' | 'clientX' | 'clientY'>,
  entries: (unknown[] | null)[],
  back?: (() => void) | null,
  origin: Element | null = document.activeElement,
): void {
  e.preventDefault()
  e.stopPropagation()
  const menu = $<HTMLElement & { button?: HTMLButtonElement }>('#menu')
  const anchor = e.type === 'click' ? origin?.getBoundingClientRect() : null
  hideMenu()
  menu.classList.remove('applications')
  function close() {
    hideMenu()
    if (origin instanceof HTMLElement && origin.isConnected && origin !== document.body)
      origin.focus({ preventScroll: true })
  }
  const items = back ? [['Назад', back, 'ArrowLeft'], null, ...entries] : entries
  menuItems(
    menu,
    items,
    async (action) => {
      if (Array.isArray(action)) return menuAt(e, action, () => menuAt(e, entries, back, origin), origin)
      close()
      try {
        if (typeof action === 'function') await action()
      } catch (error) {
        notify(error instanceof Error ? error.message : String(error))
      }
    },
    undefined,
    undefined,
  )
  menu.hidden = false
  menu.style.left =
    Math.max(6, Math.min(anchor?.left ?? e.clientX, innerWidth - menu.offsetWidth - 6)) + 'px'
  menu.style.top =
    Math.max(6, Math.min(anchor?.bottom ?? e.clientY, innerHeight - menu.offsetHeight - 6)) + 'px'
  enableMenuKeys(menu, close, back)
}

export function hideMenu() {
  const menu = $<HTMLElement & { button?: HTMLButtonElement }>('#menu')
  menu.hidden = true
  clear(menu)
  menu.button?.setAttribute('aria-expanded', 'false')
  delete menu.button
  menu.onkeydown = null
}

export function enableMenuKeys(
  menu: HTMLElement & { button?: HTMLButtonElement },
  close: () => void,
  back?: (() => void) | null,
) {
  menu.setAttribute('role', 'menu')
  const grid = menu.classList.contains('applications')
  const items = [...menu.querySelectorAll('button')]
  for (const item of items) item.setAttribute('role', 'menuitem')
  const buttons = items.filter((item) => !item.disabled)
  let prefix = '',
    lastKey = 0
  menu.onkeydown = (ev) => {
    if (!(ev.target instanceof HTMLElement)) return
    const index = buttons.findIndex((b) => b === ev.target)
    if (ev.key === 'Escape' || ev.key === 'Tab') close()
    else if (grid && ev.key === 'ArrowRight') buttons[index + 1]?.focus()
    else if (grid && ev.key === 'ArrowLeft') buttons[index - 1]?.focus()
    else if (grid && ev.key === 'ArrowDown') (buttons[index + 2] || buttons[index % 2])?.focus()
    else if (grid && ev.key === 'ArrowUp')
      (buttons[index - 2] || buttons.findLast((_, i) => i % 2 === index % 2))?.focus()
    else if (ev.key === 'ArrowLeft' && back) back()
    else if (ev.key === 'ArrowRight' && ev.target.hasAttribute('aria-haspopup')) ev.target.click()
    else if (ev.key === 'ArrowDown') buttons[(index + 1) % buttons.length]?.focus()
    else if (ev.key === 'ArrowUp')
      buttons[(index < 0 ? buttons.length - 1 : index + buttons.length - 1) % buttons.length]?.focus()
    else if (ev.key === 'Home') buttons.at(0)?.focus()
    else if (ev.key === 'End') buttons.at(-1)?.focus()
    else if (
      !ev.ctrlKey &&
      !ev.altKey &&
      !ev.metaKey &&
      !ev.isComposing &&
      ev.key.length === 1 &&
      ev.key !== ' '
    ) {
      const now = performance.now()
      const key = ev.key.toLocaleLowerCase()
      prefix = now - lastKey < 750 && prefix !== key ? prefix + key : key
      lastKey = now
      const start = prefix.length === 1 ? index + 1 : Math.max(index, 0)
      const ordered = buttons.slice(start).concat(buttons.slice(0, start))
      ordered
        .find((b) => b.querySelector('span')?.textContent.toLocaleLowerCase().startsWith(prefix))
        ?.focus()
    } else return
    ev.preventDefault()
    ev.stopPropagation()
  }
  menu.tabIndex = -1
  menu.scrollTop = 0
  if (menu.button && buttons.length) buttons[0].focus({ preventScroll: true })
  else menu.focus({ preventScroll: true })
}
