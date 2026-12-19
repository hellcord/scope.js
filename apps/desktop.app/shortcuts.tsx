import { render } from 'preact'
import { catalog } from 'std:catalog'
import { AppIcon, Glyph, Icon, fileSymbol } from 'std:glyphs'

import type { Shortcut } from './items.ts'
type ShortcutItem = {
  pin: Shortcut
  bundle?: { icon?: string; title: string }
  title: string
  point: { x: number; y: number }
}
function ShortcutIcon({ pin, bundle }: Pick<ShortcutItem, 'pin' | 'bundle'>) {
  if (bundle) return <Glyph name={bundle.icon ?? 'desktop'} />
  if (pin.link?.app && Object.hasOwn(catalog, pin.link.app)) return <AppIcon id={pin.link.app} />
  if (pin.folder || pin.link?.folder) return <Glyph name="folder" />
  const symbol = fileSymbol(pin.file ?? pin.path)
  return symbol.icon ? (
    <Icon name={symbol.icon} size={15} />
  ) : (
    <b aria-hidden="true" class={symbol.kind}>
      {symbol.text}
    </b>
  )
}

export function shortcutLayer(stage: HTMLElement, signal: AbortSignal) {
  const root = document.createElement('div')
  root.style.display = 'contents'
  stage.prepend(root)
  signal.addEventListener(
    'abort',
    () => {
      render(null, root)
      root.remove()
    },
    { once: true },
  )
  return (entries: ShortcutItem[], bind: (node: HTMLButtonElement, pin: Shortcut) => void) =>
    render(
      entries.reverse().map(({ pin, bundle, title, point }) => (
        <button
          key={pin.path}
          ref={(node) => {
            if (node) bind(node, pin)
          }}
          class={pin.link ? 'shortcut alias' : 'shortcut'}
          data-entry={pin.path}
          data-destination={pin.folder ? pin.path : undefined}
          style={{ left: point.x, top: point.y }}
          title={bundle ? title : pin.file || pin.folder || title}
        >
          <span>
            <ShortcutIcon pin={pin} bundle={bundle} />
          </span>
          <small>{title}</small>
        </button>
      )),
      root,
    )
}
