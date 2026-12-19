import './panel.css'
import { topBar, menuBar } from './renderer.tsx'
import { AppIcon } from 'std:glyphs'
import { enableMenuKeys, hideMenu, menuAt, menuItems, clear } from 'app:desktop'
import { pinAction } from 'app:dock'
import { applicationMenus } from './commands.ts'
import { names, catalog } from 'std:catalog'
import { $ } from 'std:dom'
import { emit, on } from 'std:events'
import { read, save } from 'std:storage'
import { notify } from './api.ts'
import { prefs } from 'app:settings'
import { reset, current, hideAll } from 'std:windows'
export default function panelApp(
  openApp: import('std:system').OpenApp,
  record: (enabled?: boolean) => void,
) {
  const life = new AbortController()
  const signal = life.signal
  const bar = $('#bar'),
    menu = $<HTMLElement & { button?: HTMLButtonElement }>('#menu')
  bar.hidden = false
  const update = $('#update')
  const shared = {
    Вид: [
      ['Открыть редактор и браузер', reset],
      ['Показать рабочий стол', hideAll],
      ['Скрыть панели для записи', () => record(true)],
      ['Во весь экран', fullscreen],
      ['Настройки', 'settings'],
    ],
    Съёмка: [
      ['Таймер и секундомер', 'timer'],
      ['Сцены…', 'scenes'],
      ['Сохранить сцену', () => emit('save-scene')],
      ['Следующая сцена', () => emit('control', ['next'])],
      ['Режим записи · F8', () => record(true)],
    ],
    Справка: [
      ['О проекте', 'about'],
      ['Как пользоваться', 'help'],
      [
        'Пример с просмотрами',
        () => {
          emit('edit', 'examples/views.js')
          emit('preview', 'examples/views.html')
        },
      ],
      ['HTTP-сервер Node.js', () => emit('edit', 'examples/server.cjs')],
      ['Пример для Node.js', () => emit('edit', 'examples/types.js')],
      [
        'Блок или объект?',
        () => {
          emit('edit', 'examples/block.js')
          emit('ast', 'examples/block.js')
        },
      ],
    ],
  }
  function fullscreen() {
    const task = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen()
    task.catch(() => notify('Полноэкранный режим недоступен'))
  }
  function showMenu(button: HTMLButtonElement, entries: unknown[][], back?: () => void) {
    if (!menu.hidden && menu.button === button) {
      hideMenu()
      return
    }
    hideMenu()
    button.setAttribute('aria-expanded', 'true')
    menu.style.top = ''
    menu.classList.toggle('applications', button.id === 'logo')
    menu.button = button
    const apps = button.id === 'logo'
    menuItems(
      menu,
      entries.map(([name, fn, hint]) => [name, fn, null, hint]),
      (fn) => {
        hideMenu()
        if (Array.isArray(fn)) {
          const parent = () => {
            hideMenu()
            showMenu(button, entries, back)
          }
          return showMenu(button, [['Назад', parent, '‹'], ...fn], parent)
        }
        button.focus({ preventScroll: true })
        if (typeof fn === 'string') openApp(fn, false, apps && catalog[fn]?.multiple)
        else if (typeof fn === 'function') fn()
      },
      apps ? AppIcon : null,
      apps
        ? (e, fn) =>
            menuAt(
              e,
              [pinAction(fn), ['Настроить док…', () => emit('dock-settings'), 'SlidersHorizontal']],
              null,
              button,
            )
        : null,
    )
    menu.hidden = false
    enableMenuKeys(
      menu,
      () => {
        hideMenu()
        button.focus({ preventScroll: true })
      },
      back,
    )
    menu.style.left =
      Math.min(button.getBoundingClientRect().left, innerWidth - menu.offsetWidth - 6) + 'px'
  }
  let mute = read('muted', false)
  topBar(bar, mute)
  if (update) $('time', bar).before(update)
  $('#logo').onclick = (e) =>
    showMenu(
      e.currentTarget as HTMLButtonElement,
      Object.entries(names)
        .filter(([id]) => !id.startsWith('draft_'))
        .map(([k, v]) => [v, k]),
    )
  const row = $('.app-menubar', bar)
  function drawMenu(w = current()) {
    hideMenu()
    const groups = Object.keys(applicationMenus(w, openApp, shared))
    menuBar(row, names[w?.id || 'desktop'], groups, (button, name) => {
      const menus = applicationMenus(current(), openApp, shared)
      showMenu(button, name ? menus[name] : groups.slice(2).map((key) => [key, menus[key], '›']))
    })
  }
  on('focus-window', () => drawMenu(), signal)
  drawMenu()
  const actions = {
    settings: () => openApp('settings'),
    full: fullscreen,
    volume: () => {
      mute = !mute
      save('muted', mute)
      emit('mute', mute)
      topBar(bar, mute)
    },
  }
  bar.onclick = (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-action]')
    if (b?.dataset.action && Object.hasOwn(actions, b.dataset.action))
      actions[b.dataset.action as keyof typeof actions]()
  }
  const status = $('#timer-status', bar)
  function showTimer(text: string) {
    status.hidden = !text
    status.textContent = text || ''
  }
  status.onclick = () => openApp('timer')
  on('timer-status', showTimer, signal)
  emit('request-timer-status')
  const date = new Intl.DateTimeFormat('ru-RU', { weekday: 'short', day: 'numeric', month: 'short' })
  const times = [false, true].map(
    (seconds) =>
      new Intl.DateTimeFormat('ru-RU', {
        hour: '2-digit',
        minute: '2-digit',
        second: seconds ? '2-digit' : undefined,
      }),
  )
  let timer: number | undefined
  function clock() {
    clearTimeout(timer)
    const now = new Date()
    $('time', bar).textContent =
      (prefs.showDate ? date.format(now).replace('.', '') + '  ' : '') +
      times[+!!prefs.showSeconds].format(now)
    const period = prefs.showSeconds ? 1000 : 60000
    timer = setTimeout(clock, period - (now.getTime() % period))
  }
  clock()
  on('settings', clock, signal)
  return {
    close() {
      life.abort()
      clearTimeout(timer)
      hideMenu()
      bar.onclick = null
      clear(row)
      clear(bar)
      bar.hidden = true
    },
  }
}
