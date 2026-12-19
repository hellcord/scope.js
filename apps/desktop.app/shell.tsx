import type { ShellWindow } from 'std:windows'
type Resize = (e: PointerEvent, direction: string) => void
type IconView = import('preact').ComponentType<{ id: string }>
import { render } from 'preact'
import { Icon, Tool } from 'std:glyphs'
import { names } from 'std:catalog'

const directions = ['n', 's', 'e', 'w', 'ne', 'nw', 'sw', 'se']
function WindowFrame({ win, resize }: { win: ShellWindow; resize: Resize }) {
  return (
    <>
      <div class="titlebar">
        <div class="lights">
          <Tool action="min" label="Свернуть" symbol="Minus" onClick={() => win.hide(false)} />
          <Tool
            action="max"
            label={win.max ? 'Восстановить' : 'Развернуть'}
            symbol={win.max ? 'Copy' : 'Square'}
            size={13}
            onClick={() => win.maximize()}
          />
          <Tool action="close" label="Закрыть" symbol="X" onClick={() => win.hide(true)} />
        </div>
        <div class="tools" />
        <strong>{names[win.id]}</strong>
        <div class="end" />
      </div>
      <div class="body" />
      {directions.map((d) => (
        <div key={d} class={'handle ' + d} onPointerDown={(e) => resize(e, d)} />
      ))}
    </>
  )
}

export function mountFrame(win: ShellWindow, resize: Resize, signal: AbortSignal) {
  let maximized: boolean | undefined
  function update() {
    if (maximized === win.max) return
    maximized = win.max
    render(<WindowFrame win={win} resize={resize} />, win.el)
  }
  update()
  signal.addEventListener('abort', () => render(null, win.el), { once: true })
  return update
}

export function menuItems(
  root: HTMLElement,
  items: (unknown[] | null)[],
  select: (action: unknown) => void,
  AppIcon?: IconView | null,
  context?: ((e: MouseEvent, id: string) => void) | null,
) {
  render(
    items.map((entry, i) => {
      if (!entry) return <hr key={i} />
      const [label, action, symbol, hint] = entry
      return (
        <button
          key={i}
          disabled={!action}
          aria-haspopup={Array.isArray(action) ? 'menu' : undefined}
          class={AppIcon ? 'app-choice' : symbol === 'Trash2' ? 'destructive' : undefined}
          onClick={() => select(action)}
          onContextMenu={
            context && typeof action === 'string' && action !== 'desktop'
              ? (e) => context(e, action)
              : undefined
          }
        >
          {AppIcon && typeof action === 'string' ? (
            <AppIcon id={action} />
          ) : (
            typeof symbol === 'string' && symbol && <Icon name={symbol} size={15} />
          )}
          <span>{String(label)}</span>
          {!!hint && <small>{String(hint)}</small>}
        </button>
      )
    }),
    root,
  )
}

export function clear(root: HTMLElement) {
  render(null, root)
}
