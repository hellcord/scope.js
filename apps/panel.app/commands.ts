import { commands } from 'app:desktop'
import { desktop } from 'std:disk'
import { downloadLink } from 'app:files'
import { catalog, names } from 'std:catalog'
import { getWindow, capture, focusWindow, arrange, tileVisible } from 'std:windows'

import { createProgram, createLinuxExample } from 'std:packages'
import { isJS } from 'std:workspace'

import type { OpenApp } from 'std:system'
import type { ShellWindow } from 'std:windows'
type Menus = Record<string, unknown[][]>
const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+'
const windowName = ({ id, key }: { id: string; key: string }) => {
  const title = getWindow(key)?.app.description?.()
  return names[id] + (title ? ' — ' + title : '')
}
export function applicationMenus(w: ShellWindow | undefined, open: OpenApp, shared: Menus) {
  const id = w?.id ?? 'desktop'
  const c = commands(w, open)
  const windows = [
    ...(catalog[id]?.multiple ? [['Новое окно', c.newWindow, 'Alt+N']] : []),
    ...(w
      ? [
          ['Свернуть', c.minimize],
          ...(innerWidth >= 850
            ? [
                ['Развернуть или восстановить', c.maximize],
                ['Левая половина', () => w.snap('left'), 'Alt+Shift+←'],
                ['Правая половина', () => w.snap('right'), 'Alt+Shift+→'],
                ['Исходный размер', () => w.snap(null), 'Alt+Shift+↓'],
                ['Расположить рядом', tileVisible],
              ]
            : []),
          ['Закрыть окно', c.close, mod + 'Shift+W'],
        ]
      : []),
    ['Восстановить расположение', arrange],
    ...capture()
      .reverse()
      .map((item) => [
        windowName(item),
        () => focusWindow(item.key),
        item.key === w?.key ? '✓' : item.minimized ? '−' : '',
      ]),
  ]
  const file: unknown[][] = [
    ['Новый файл', c.newFile, 'Alt+Shift+N'],
    ['Открыть файл…', c.open, mod + 'O'],
    ['Открыть папку…', c.folder, mod + 'Shift+O'],
  ]
  const project = [
    ['Новое приложение…', createProgram],
    ['Скачать папку ZIP', c.zip],
    ['Explorer', 'files'],
  ]
  const custom: Record<string, unknown[][]> = {}
  if (w && id === 'editor') {
    if (c.detach) {
      file.splice(1, 0, ['Новая папка', c.newFolder])
      file.push(['Закрыть папку', c.detach])
    }
    file.push(
      ['Сохранить', c.save, mod + 'S'],
      ['Скачать текущий файл', c.download],
      ['Закрыть вкладку', c.closeTab, mod + 'W'],
    )
    const { mode, path } = w.app.snapshot?.() ?? {}
    const modes = [
      ['auto', 'Автоматически'],
      ['web', 'В браузере'],
      ['node', 'Node.js'],
    ]
    custom.Код = [
      ['Палитра команд', path ? c.palette : null, 'F1'],
      ['Форматировать документ', path ? c.format : null, 'Shift+Alt+F'],
      ['Подключить LSP…', path ? c.connectLsp : null],
      ['Отключить LSP', c.hasLsp?.() ? c.disconnectLsp : null],
      ['Форматировать при сохранении', c.toggleFormat, c.formatEnabled?.() ? '✓' : ''],
      ['Запустить', path ? c.run : null, 'F5'],
      [
        'Режим запуска',
        modes.map(([key, label]) => [label, () => c.setRunMode?.(key), key === mode ? '✓' : '']),
        '›',
      ],
      ['Запустить в Node.js', path ? c.runNode : null],
      ['Анализ AST', path && isJS(path) ? c.ast : null],
      ...(c.side ? [['Проводник', c.side, mod + 'B']] : []),
      ['Новый терминал', c.terminal, mod + '`'],
    ]
    if (w.el.querySelector<HTMLElement>('[data-action=install]')?.hidden === false)
      custom.Код.push(['Установить приложение', c.click('install')])
  } else if (id === 'browser') {
    file.splice(
      0,
      file.length,
      ['Новая вкладка', c.newTab, mod + 'T'],
      ['Открыть файл…', c.open, mod + 'O'],
      ['Загрузить по ссылке…', c.fetch],
      ['Загрузки', c.downloads],
      ['Закрыть вкладку', c.closeTab, mod + 'W'],
    )
    custom.Переход = [
      ['Назад', c.back, 'Alt+←'],
      ['Вперёд', c.forward, 'Alt+→'],
      ['Адресная строка', c.address, mod + 'L'],
      ['Обновить', c.reload, mod + 'R'],
      ['Найти на странице', c.find, mod + 'F'],
      ['Локальный сервер', c.server],
      ['DevTools', c.devtools, 'F12'],
    ]
  } else if (id === 'terminal') {
    custom.Сеанс = [
      ['Новый терминал', c.terminal, mod + 'N'],
      ['Очистить экран', c.clear],
      ['Monitor', 'monitor'],
    ]
  } else if (id === 'monitor') {
    custom.Процессы = [
      ['Все процессы', c.click('all')],
      ['Приложения', c.click('apps')],
      ['Linux', c.click('linux')],
      ['Найти процесс', c.find, mod + 'F'],
    ]
  } else if (id === 'files') {
    file.push(['Загрузить по ссылке…', c.fetch])
    custom.Переход = [
      ['Домашняя папка', c.click('disk')],
      ['Загрузки', c.click('downloads')],
      ['Рабочий стол', c.click('desktop')],
      ['Диск', c.click('root')],
      ['Программы', c.click('apps')],
      ['Мои программы', c.personalApps],
      ['На уровень выше', c.up, 'Alt+↑'],
      ['Ввести путь', c.address, mod + 'L'],
    ]
  } else if (id === 'music' || id === 'video') {
    custom.Плеер = [
      ['Пауза или продолжить', c.toggle],
      ['Предыдущая запись', c.previous],
      ['Следующая запись', c.next],
    ]
  } else if (id === 'ast') {
    custom.Анализ = [
      ['Дерево', 'tree'],
      ['JSON', 'json'],
      ['Токены', 'tokens'],
    ].map(([label, mode]) => [
      label,
      () => w?.el.querySelector<HTMLElement>('[data-mode=' + mode + ']')?.click(),
    ])
  } else if (id === 'settings')
    custom.Настройки = [
      ['Оформление', () => w?.app.section?.('look')],
      ['Док', () => w?.app.section?.('dock')],
      ['Рабочий стол', () => w?.app.section?.('desktop')],
      ['Сбросить оформление', c.click('reset')],
      ['Вернуть окна на места', c.click('arrange')],
    ]
  else if (id === 'scenes')
    custom.Сцены = [
      [
        'Сохранить окна',
        w?.el.querySelector<HTMLButtonElement>('[data-action=saveScene]')?.disabled
          ? null
          : c.click('saveScene'),
      ],
      [
        'Начать показ',
        w?.el.querySelector<HTMLButtonElement>('[data-action=play]')?.disabled ? null : c.click('play'),
      ],
    ]
  if (c.detachTab) file.push(['Перенести вкладку в новое окно', c.detachTab])
  if (!w)
    file.push(
      ['Открыть в Explorer', c.newWindow, 'Alt+N'],
      ['Найти', c.find, mod + 'F'],
      ['Загрузить по ссылке…', () => downloadLink(desktop)],
    )
  if (!w || id === 'files') file.push(['Новая папка', c.newFolder])
  const menus: Menus = {
    Файл: [
      ...file,
      ...(id === 'files'
        ? [
            ['Новое окно', c.newWindow, 'Alt+N'],
            ['Найти', c.find, mod + 'F'],
            project[0],
            ['Пример с Linux', createLinuxExample],
          ]
        : project),
    ],
    ...custom,
    ...shared,
    Окно: windows,
  }
  if (id === 'files')
    menus.Вид = [
      ['Значки', c.icons, c.iconView ? '✓' : ''],
      ['Список', c.list, c.iconView ? '' : '✓'],
      [c.hiddenFiles ? 'Скрыть скрытые файлы' : 'Показать скрытые файлы', c.toggleHidden, 'Ctrl+H'],
      ...menus.Вид,
    ]
  if (id === 'browser') menus.Файл = file
  if (['ast', 'music', 'video'].includes(id)) menus.Файл = [['Открыть файл…', c.open, mod + 'O']]
  if (['timer', 'about', 'help', 'monitor', 'settings', 'scenes', 'terminal', 'notes'].includes(id))
    delete menus.Файл
  if (id === 'help')
    menus.Справка = [
      ['Найти в справке', c.find, mod + 'F'],
      ...menus.Справка.filter(([, fn]) => fn !== 'help'),
    ]
  if (id === 'about') menus.Справка = menus.Справка.filter(([, fn]) => fn !== 'about')
  for (const [name, items] of Object.entries(w?.app.menu || {})) {
    if (Object.hasOwn(menus, name)) menus[name] = [...menus[name], ...items]
    else Object.defineProperty(menus, name, { value: items, enumerable: true })
  }
  return menus
}
