import type { Listen } from 'std:windows'
import { useLayoutEffect, useRef, useReducer, useState } from 'preact/hooks'
import { ArrowDown, ArrowUp, Minus, PanelsTopLeft, Plus, RotateCcw, Upload } from 'lucide'
import { Button, ColorPicker, Range, Select, Switch } from 'std:ui'
import { dockChoices, pins, pin, unpin, movePin } from 'app:dock'
import { prefs, defaults, apply, wallpaper, wallpaperFromDisk } from './api.ts'
import { imageType } from 'std:media'
import { openFile } from 'app:files'
import { names } from 'std:catalog'
import { AppIcon } from 'std:glyphs'
import { emit } from 'std:events'
import './preferences.css'

const pages = { look: 'Оформление', dock: 'Док', desktop: 'Рабочий стол' }
const papers = {
  dusk: 'Закат',
  waves: 'Волны',
  '#151622': 'Графит',
  '#213347': 'Океан',
  '#43386e': 'Сирень',
}
const alignments = [
  { value: 'left', label: 'Слева' },
  { value: 'center', label: 'По центру' },
  { value: 'right', label: 'Справа' },
]
type Preferences = typeof prefs
type ToggleName = {
  [K in keyof Preferences]: Preferences[K] extends boolean ? K : never
}[keyof Preferences]
const pixels = (value: number) => value + ' px'

function update<K extends keyof Preferences>(name: K, value: Preferences[K]) {
  prefs[name] = value
  apply()
}
function setting<K extends keyof Preferences>(name: K) {
  return {
    name,
    inline: true,
    value: prefs[name],
    onValueChange: (value: Preferences[K]) => update(name, value),
  }
}
function Toggle({ name, label }: { name: ToggleName; label: string }) {
  return (
    <Switch
      label={label}
      name={name}
      checked={prefs[name]}
      onValueChange={(value) => update(name, value)}
    />
  )
}
function reset<K extends keyof Preferences>(keys: K[]) {
  for (const key of keys) prefs[key] = defaults[key]
  apply()
}
async function upload() {
  try {
    const path = await openFile({ filter: (path) => !!imageType(path) })
    if (path) await wallpaperFromDisk(path)
  } catch (error) {
    emit('notice', error instanceof Error ? error.message : String(error))
  }
}

function Appearance() {
  return (
    <>
      <h3>Обои</h3>
      <div class="papers">
        {Object.entries(papers).map(([id, label]) => (
          <Button
            key={id}
            label={label}
            data-paper={id}
            aria-pressed={id === prefs.paper}
            style={{ background: id.startsWith('#') ? id : 'url(/' + id + '.svg) center / cover' }}
            onClick={() => update('paper', id)}
          />
        ))}
      </div>
      <div class="paper-import">
        <Button action="upload" icon={Upload} aria-pressed={prefs.paper === 'custom'} onClick={upload}>
          Выбрать файл…
        </Button>
        <small>или перетащите изображение</small>
      </div>
      <Toggle name="light" label="Светлая тема" />
      <ColorPicker {...setting('accent')} label="Цвет акцента" />
      <Range {...setting('font')} label="Размер кода" min={12} max={30} formatValue={pixels} />
      <Toggle name="plainPanels" label="Непрозрачные панели" />
      <Toggle name="reduceMotion" label="Уменьшить движение окон" />
      <Button
        action="reset"
        icon={RotateCcw}
        onClick={() => reset(['paper', 'font', 'accent', 'light', 'plainPanels', 'reduceMotion'])}
      >
        Сбросить оформление
      </Button>
    </>
  )
}

function Dock() {
  const ids = pins()
  const available = dockChoices().filter((id) => !ids.includes(id))
  const [choice, choose] = useState('')
  const selected = available.includes(choice) ? choice : available[0]
  const add = useRef<HTMLSelectElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const focus = useRef<{ index: number; action: string } | null>(null)
  useLayoutEffect(() => {
    const next = focus.current
    if (!next) return
    focus.current = null
    const row = list.current?.children[next.index]
    if (!row) return add.current?.focus()
    const target =
      row.querySelector<HTMLElement>('[data-action="' + next.action + '"]:enabled') ??
      row.querySelector<HTMLElement>('button:enabled')
    target?.focus()
  })
  function move(i: number, delta: number) {
    focus.current = {
      index: delta ? i + delta : Math.min(i, ids.length - 2),
      action: delta < 0 ? 'up' : delta > 0 ? 'down' : 'remove',
    }
    if (delta) movePin(ids[i], i + delta)
    else void unpin(ids[i])
  }
  return (
    <>
      <Toggle name="noDock" label="Скрыть док" />
      <Toggle name="showRunning" label="Показывать запущенные приложения" />
      <Range {...setting('dockSize')} label="Размер значков" min={20} max={42} formatValue={pixels} />
      <Select {...setting('dockAlign')} label="Положение" options={alignments} />
      <h3>Закреплённые приложения</h3>
      <div class="pin-add">
        <Select
          controlRef={add}
          aria-label="Приложение для дока"
          disabled={!selected}
          value={selected ?? ''}
          options={available.map((id) => ({ value: id, label: names[id] }))}
          onValueChange={(id) => choose(String(id))}
        />
        <Button action="pin" icon={Plus} disabled={!selected} onClick={() => pin(selected)}>
          Закрепить
        </Button>
      </div>
      <div class="pin-list" ref={list}>
        {ids.length
          ? ids.map((id, i) => (
              <div key={id} data-pin={id}>
                <AppIcon id={id} />
                <span>{names[id]}</span>
                <Button
                  action="up"
                  label={'Переместить выше · ' + names[id]}
                  icon={ArrowUp}
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                />
                <Button
                  action="down"
                  label={'Переместить ниже · ' + names[id]}
                  icon={ArrowDown}
                  disabled={i === ids.length - 1}
                  onClick={() => move(i, 1)}
                />
                <Button
                  action="remove"
                  label={'Открепить · ' + names[id]}
                  icon={Minus}
                  onClick={() => move(i, 0)}
                />
              </div>
            ))
          : 'Нет закреплённых приложений'}
      </div>
      <Button
        action="defaultDock"
        icon={RotateCcw}
        onClick={() => reset(['dockPins', 'dockSize', 'noDock', 'dockAlign', 'showRunning'])}
      >
        Восстановить док
      </Button>
    </>
  )
}

export default function Settings({
  listen,
  controls,
}: {
  listen: Listen
  controls: { section?: (id: string) => void; wallpaper?: typeof wallpaper }
}) {
  const [active, section] = useState('look')
  const root = useRef<HTMLDivElement>(null)
  const [, refresh] = useReducer((n) => n + 1, 0)
  useLayoutEffect(() => {
    for (const event of ['settings', 'dock-change', 'programs', 'scenes']) listen(event, refresh)
  }, [])
  useLayoutEffect(() => {
    if (root.current) root.current.scrollTop = 0
  }, [active])
  controls.section = section
  controls.wallpaper = wallpaper
  return (
    <div class="preferences" ref={root}>
      <nav aria-label="Разделы настроек">
        {Object.entries(pages).map(([id, label]) => (
          <Button key={id} data-section={id} aria-pressed={active === id} onClick={() => section(id)}>
            {label}
          </Button>
        ))}
      </nav>
      <section data-page="look" hidden={active !== 'look'}>
        <Appearance />
      </section>
      <section data-page="dock" hidden={active !== 'dock'}>
        <Dock />
      </section>
      <section data-page="desktop" hidden={active !== 'desktop'}>
        <h3>Часы</h3>
        <Toggle name="showDate" label="Показывать дату" />
        <Toggle name="showSeconds" label="Показывать секунды" />
        <h3>Ярлыки и окна</h3>
        <Toggle name="noLabels" label="Скрыть подписи ярлыков" />
        <Button action="arrange" icon={PanelsTopLeft} onClick={() => emit('arrange')}>
          Восстановить расположение окон
        </Button>
        <p>Для записи нажмите F8, чтобы скрыть панели и ярлыки. Esc вернёт их на экран.</p>
      </section>
    </div>
  )
}
