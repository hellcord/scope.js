import { useLayoutEffect } from 'preact/hooks'
import { createPortal } from 'preact/compat'
import { Icon } from 'std:glyphs'
import type { SystemWindow } from 'std:windows'
import { volumes } from './volumes.tsx'
import { $ } from 'std:dom'
import { homePlaces } from './places.ts'
import { packageRoot } from 'std:volume'
import './files.css'

const places = [
  ...homePlaces,
  ['root', 'Диск', 'HardDrive', '/'],
  ['apps', 'Программы', 'PanelsTopLeft', packageRoot],
]
export type Controller = ReturnType<typeof volumes>
export default function Files({ root, bar, listen, ctx, controls }: SystemWindow) {
  useLayoutEffect(() => {
    const { close, ...controller } = volumes(root, bar, listen, ctx)
    Object.assign(controls, controller)
    return close
  }, [])
  return (
    <>
      {createPortal(
        <label class="file-search">
          <Icon name="Search" size={14} />
          <input type="search" placeholder="Поиск" aria-label="Найти файл" />
        </label>,
        $('.tools', bar),
      )}
      <nav class="locations">
        {places.map(([action, label, symbol, path]) => (
          <button
            key={action}
            data-action={action}
            title={label}
            aria-label={label}
            data-place={path}
            data-destination={path !== '/' && path !== packageRoot ? path : undefined}
          >
            <Icon name={symbol} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
      <div class="volume" />
    </>
  )
}
