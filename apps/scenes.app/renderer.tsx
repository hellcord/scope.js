import type { Listen } from 'std:windows'
import type { Scene } from 'std:system'
import { menuAt } from 'app:desktop'
import { approve, ask } from 'app:dialogs'
import { useLayoutEffect, useState } from 'preact/hooks'
import { createPortal } from 'preact/compat'
import { Plus, Play, Film, Ellipsis } from 'lucide'
import { Button } from 'std:ui'
import { $, bind } from 'std:dom'
import { emit } from 'std:events'
import { read, save } from 'std:storage'
import { names } from 'std:catalog'

export default function Scenes({
  root: el,
  bar,
  listen,
}: {
  root: HTMLElement
  bar: HTMLElement
  listen: Listen
}) {
  const [{ items, selected }, setScenes] = useState<{ items: Scene[]; selected?: number }>(() => ({
    selected: undefined,
    items: read('scenes', []),
  }))
  useLayoutEffect(() => {
    const list = $('.scene-list', el)
    const interval = $<HTMLInputElement>('input', el)
    bind(bar, { saveScene: () => emit('save-scene') })
    const index = (b: HTMLElement) => Number(b.closest<HTMLElement>('.scene-row')?.dataset.i)
    bind(el, {
      show: (b) => emit('control', ['scene', index(b) + 1]),
      manage: (b, e) => {
        const i = index(b)
        const items: Scene[] = read('scenes', [])
        const entry = items[i]
        const move = (to: number) => {
          ;[items[i], items[to]] = [items[to], items[i]]
          save('scenes', items)
          emit('scene-moved', [i, to])
          queueMicrotask(() => focusRow(to))
        }
        const focusRow = (n: number) =>
          list.querySelector<HTMLElement>('[data-i="' + n + '"] [data-action=manage]')?.focus()
        menuAt(
          e,
          [
            [
              'Переименовать…',
              async () => {
                const name = await ask('Название сцены', entry.name, { accept: 'Переименовать' })
                if (!name) return
                entry.name = name
                save('scenes', items)
                emit('scene-selection')
                focusRow(i)
              },
              'Pencil',
            ],
            ['Перезаписать…', () => emit('save-scene', i), 'RefreshCw'],
            ['Переместить выше', i > 0 ? () => move(i - 1) : null, 'ArrowUp'],
            ['Переместить ниже', i + 1 < items.length ? () => move(i + 1) : null, 'ArrowDown'],
            null,
            [
              'Удалить…',
              async () => {
                if (!(await approve('Удалить сцену «' + entry.name + '»?'))) return
                items.splice(i, 1)
                save('scenes', items)
                emit('scene-deleted', i)
                if (items.length) queueMicrotask(() => focusRow(Math.min(i, items.length - 1)))
                else $<HTMLButtonElement>('[data-action=saveScene]', bar).focus()
              },
              'Trash2',
            ],
          ],
          null,
          b,
        )
      },
      record: () => {
        emit('control', ['min', 'scenes'])
        emit('control', ['record', 'on'])
      },
      play: () => {
        if (interval.reportValidity()) {
          save('interval', +interval.value)
          emit('control', ['play', +interval.value])
        }
      },
    })

    listen('scenes', (selected) => setScenes({ items: read('scenes', []), selected }))
    emit('scene-selection')
  }, [])
  return (
    <>
      {createPortal(
        <Button
          disabled={items.length >= 9}
          action="saveScene"
          label="Новая сцена · Сохранить текущие окна"
          icon={Plus}
        >
          Новая сцена
        </Button>,
        $('.tools', bar),
      )}
      <div class="scene-list">
        {items.length ? (
          items.map((scene, i) => (
            <div key={i} class={'scene-row' + (selected === i ? ' selected' : '')} data-i={i}>
              <button data-action="show" aria-current={selected === i} title={scene.name}>
                <kbd>Alt {i + 1}</kbd>
                <span>
                  {scene.name}
                  <small>
                    {scene.windows
                      .map((w) => names[w.id])
                      .filter(Boolean)
                      .join(' · ') || 'Рабочий стол'}
                  </small>
                </span>
              </button>
              <Button action="manage" label={'Действия · ' + scene.name} icon={Ellipsis} />
            </div>
          ))
        ) : (
          <>
            <h3>Сцены для записи</h3>
            <p>
              Расставьте окна и нажмите «Новая сцена». Сохранятся расположение окон, файл в редакторе,
              адрес страницы и оформление.
            </p>
          </>
        )}
        {items.length === 9 && (
          <p>Сохранено 9 из 9 сцен. Откройте меню сцены, чтобы перезаписать или удалить её.</p>
        )}
        <p>
          Alt + 1…9 выбирает сцену. Alt + [ и Alt + ] переключают сцены. F8 скрывает панели и ярлыки. Esc
          завершает показ.
        </p>
      </div>
      <footer>
        <label>
          Интервал{' '}
          <input type="number" required min="1" max="3600" defaultValue={Number(read('interval', 5))} />{' '}
          с
        </label>
        <span class="space" />
        <Button disabled={!items.length} action="play" label="Показ по очереди" icon={Play}>
          Показ
        </Button>
        <Button action="record" label="F8 · Скрыть панели" icon={Film}>
          F8
        </Button>
      </footer>
    </>
  )
}
