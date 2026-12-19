import './help.css'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { Button, Field } from 'std:ui'
import type { WindowProps } from 'std:renderer'

type HelpProps = WindowProps<{ titles: Record<string, string> }>

export default function Help({ params, ipcRenderer, signal, onCommand }: HelpProps) {
  const search = useRef<HTMLInputElement>(null)
  const article = useRef<HTMLElement>(null)
  const empty = useRef<HTMLParagraphElement>(null)
  const status = useRef<HTMLElement>(null)
  const sections: [string, string, import('preact').ComponentChildren][] = [
    [
      'Перенос файлов',
      'files',
      'Один щелчок выделяет, двойной щелчок или Enter открывает. Для группы протяните рамку на свободном месте, зажмите Shift для диапазона или Ctrl/Cmd для отдельных объектов. Esc снимает выделение. Чтобы открыть папку в новом окне, используйте контекстное меню. Между окнами Explorer перетаскивание перемещает объект, с Ctrl или Alt создаётся копия. Из папок только для чтения файлы копируются. Правый клик по рабочей папке открывает меню с командой «Терминал здесь».',
    ],
    [
      'Рабочий стол',
      'files',
      <>
        В меню «Вид» выберите «Значки» или «Список». Ctrl + H показывает скрытые файлы. В Explorer
        откройте «Рабочий стол». Это папка <code>/home/user/Desktop</code>. Щёлкните правой кнопкой по
        файлу или папке, чтобы переименовать, скопировать или удалить объект. Перетащите файл на папку,
        чтобы переместить его. С зажатым Ctrl создаётся копия.
      </>,
    ],
    [
      'Раскладка окон',
      'editor',
      <>
        Перетащите заголовок к боковой границе или в угол. Правый щелчок по заголовку → «Расположить
        рядом» размещает до четырёх окон. <kbd>Alt + Shift + ← / →</kbd> выбирает половину экрана,{' '}
        <kbd>↑</kbd> с теми же клавишами разворачивает окно, <kbd>↓</kbd> возвращает исходный размер.
      </>,
    ],
    [
      'Редактор и файлы',
      'editor',
      <>
        Перетащите файлы, папку или ZIP с компьютера на рабочий стол. В редакторе нажмите{' '}
        <kbd>Alt + O</kbd> для открытия файла или <kbd>Alt + Shift + O</kbd> для папки. В диалоге
        перейдите в нужную папку и нажмите «Открыть». В дереве редактора один щелчок открывает
        предпросмотр. Название временной вкладки выделено курсивом. Двойной щелчок или первая правка
        закрепляют вкладку. Перетащите файл в область кода, чтобы открыть его во вкладке и сохранить
        текущую папку. Внутри дерева перетаскивание перемещает файлы и папки, а с Ctrl или Alt создаёт
        копию. Из Explorer и с рабочего стола в дерево попадает копия. Кнопки над деревом создают файл
        или папку. Введите имя и нажмите Enter. Для отмены нажмите Esc. Чтобы сменить или закрыть папку,
        откройте меню «Файл». Боковая панель доступна только при открытой папке. Скрыть или показать её
        можно сочетанием Ctrl или ⌘ + B. Кнопка «+» создаёт черновик unnamed. Нажмите Ctrl или ⌘ + S,
        выберите папку и введите имя файла. Дальнейшие правки сохраняются автоматически.
      </>,
    ],
    [
      'Подсказки и форматирование',
      'editor',
      <>
        Нажмите <kbd>F1</kbd> для палитры команд, <kbd>Ctrl + Пробел</kbd> для подсказок,
        <kbd>F12</kbd> для перехода к определению в открытом файле или <kbd>F8</kbd> для перехода к
        ошибке. Форматирование доступно по <kbd>Shift + Alt + F</kbd>. В меню «Код» можно включить
        форматирование при сохранении. Для подключения внешнего языкового сервера выберите «Код →
        Подключить LSP…». Укажите локальный WebSocket только для доверенного сервера. Он получит
        содержимое активного файла и следующих открываемых вкладок. Для отключения нажмите LSP внизу
        редактора.
      </>,
    ],
    [
      'Окна и сочетания клавиш',
      'editor',
      <>
        Меню сверху меняется вместе с активным окном. <kbd>Alt + N</kbd> создаёт новое окно Explorer,
        редактора, браузера или терминала. Можно также нажать Shift и значок в доке. Переключайтесь через
        «Окно». Перетащите вкладку Editor или Browser за границу полосы вкладок, чтобы открыть её в новом
        окне. <kbd>Alt + W</kbd> закрывает вкладку, <kbd>Alt + Shift + W</kbd> закрывает окно.
      </>,
    ],
    [
      'Запуск и AST',
      'ast',
      <>
        Запустите код сочетанием <kbd>⌘ / Ctrl + Enter</kbd> или <kbd>F5</kbd>. В меню «Код → Режим
        запуска» можно выбрать браузер или Node.js. В Terminal остановите скрипт через <kbd>Ctrl+C</kbd>.
        Для интерактивной работы введите <code>node</code>, для выхода — <code>.exit</code>. Чтобы
        посмотреть дерево синтаксиса, откройте JavaScript-файл и выберите «Код → Анализ AST». В AST есть
        свой выбор файла. Переключение вкладок Editor не меняет анализируемый документ. Выберите узел для
        перехода к коду.
      </>,
    ],
    [
      'Браузер и DevTools',
      'browser',
      <>
        Введите домен, <code>fs:///index.html</code> или <code>localhost:3000</code>. Кнопка ▶ открывает
        текущую папку на виртуальном localhost:8080. Нажмите F12 или крайнюю правую кнопку DevTools. В
        Elements можно выбрать элемент и изменить его стили, в Console выполнить код, в Sources
        посмотреть исходники, в Network проверить локальные запросы. Панель можно закрепить снизу или
        справа и менять её размер за разделитель. Внешние сайты доступны для просмотра, если они
        разрешают встраивание.
      </>,
    ],
    [
      'Создать приложение',
      'files',
      <>
        В Explorer откройте «Программы» или в Bash выполните <code>cd /apps</code>. Исходники доступны
        только для чтения. Чтобы создать свой пакет, выберите «Файл → Новое приложение…». Свои программы
        вы найдёте в «Переход → Мои программы» или в <code>~/apps</code>. В папке .app откроется файл из
        манифеста. Он создаёт окна Window и загружает в них HTML, JS, TS, JSX или TSX. Для JSX и TSX
        доступен Preact. В manifest.json укажите main для JS или entry для HTML. Чтобы посмотреть
        исходники, выберите «Показать содержимое» в контекстном меню. «Файл → Пример с Linux» показывает
        запрос команды и вывод во втором окне. В автоматическом режиме F5 запускает черновик. Кнопка
        «Установить приложение» в заголовке редактора добавляет его в меню Scope.js. Поле commands в
        manifest.json связывает команды Bash с JS-модулями. Например, <code>code .</code> открывает
        текущий проект в Editor. Чтобы обновить программу, установите её ещё раз.
      </>,
    ],
    [
      'Передать урок зрителям',
      'files',
      'Нажмите правой кнопкой на папку в Explorer и выберите «Скачать ZIP». Проверьте содержимое перед отправкой. Зрители могут перетащить ZIP на рабочий стол и запустить пример клавишей F5. Повторный импорт создаст новую копию.',
    ],
    [
      'Диск и Linux',
      'files',
      <>
        В «Домашней» вы видите файлы из <code>/home/user</code>. Они хранятся в IndexedDB браузера и
        доступны даже при остановленном Linux. «Диск» открывает корневую папку. Linux запускается вместе
        со Scope.js. При первом входе загружается образ Alpine с Bash, Node.js, npm, Bun, Python 3, g++,
        Git и curl. Дальше он доступен офлайн. Для запуска TypeScript введите <code>bun run имя.ts</code>
        , для Python — <code>python main.py</code>. Чтобы собрать и запустить программу на C++, выполните{' '}
        <code>g++ main.cpp -o main &amp;&amp; ./main</code>.
      </>,
    ],
    [
      'Сеть и npm',
      'terminal',
      <>
        В Bash введите <code>npm install is-number@7</code>, затем{' '}
        <code>node -p "require('is-number')(42)"</code>. Для Bun используйте{' '}
        <code>bun add is-number@7</code>. В домашней папке установленные зависимости сразу видны в
        Explorer. Чтобы загрузить файл, выполните{' '}
        <code>scope get https://registry.npmjs.org/is-number/latest meta.json</code>. Без сетевого шлюза
        работают публичный реестр npm и загрузки по ссылкам с поддержкой CORS. Для внешних соединений из
        curl, Git и Node.js нужен Wisp.
      </>,
    ],
    [
      'Загрузки',
      'files',
      'В Explorer выберите папку и выберите «Файл → Загрузить по ссылке…». В браузере та же команда доступна через меню «Файл» и сохраняет результат в «Загрузки». Если имя занято, система добавит номер.',
    ],
    [
      'Monitor и процессы',
      'monitor',
      <>
        В Monitor можно найти приложение или процесс Linux по имени и PID, перейти к окну или завершить
        процесс. Откройте Monitor из меню «Сеанс» терминала или командой <code>monitor</code>. В Bash
        команда <code>scope ps</code> покажет приложения, <code>editor main.js</code> откроет файл, а{' '}
        <code>scope kill music</code> закроет плеер.
      </>,
    ],
    [
      'Видео и музыка',
      'video',
      `Откройте MP3 в Music или MP4 в Video через меню файла «Открыть с помощью». Записи можно перетаскивать в плеер. Для паузы нажмите пробел, для перемотки на пять секунд используйте стрелки. Кнопка «Код» открывает исходник урока, если он есть.`,
    ],
    [
      'Сцены для видео',
      'scenes',
      'Расставьте окна и выберите «Съёмка → Сохранить сцену». Alt + 1…9 переключает сцены. F8 скрывает панели и ярлыки. Esc завершает показ. Для автоматической смены сцен задайте интервал и нажмите «Показ».',
    ],
    [
      'Таймер и секундомер',
      'timer',
      'Задайте минуты и секунды и нажмите «Старт». Сверните Timer и следите за временем на верхней панели. Нажмите на время, чтобы вернуться. В режиме записи уведомление о завершении не появится. Закрытие окна сбрасывает отсчёт. В секундомере кнопка «Отсечка» сохраняет время с начала замера.',
    ],
    [
      'Док и оформление',
      'settings',
      'Нажмите правой кнопкой на приложение в меню Scope.js, чтобы закрепить его в доке. Перетащите значок в доке для изменения порядка. В Settings → Док есть те же действия с клавиатуры, размер и положение значков. Выберите обои из домашней папки или перетащите изображение в настройки.',
    ],
    [
      'Окна и запись',
      'settings',
      <>
        Перетаскивайте окно за заголовок, двойной щелчок его развернёт. Правый щелчок по доку добавляет
        ярлык. Пункт «Вид → Скрыть панели для записи» убирает панели. Верните их клавишей <kbd>Esc</kbd>.
      </>,
    ],
  ]
  useLayoutEffect(() => {
    const input = search.current
    const list = article.current
    const emptyResult = empty.current
    const statusText = status.current
    if (!input || !list || !emptyResult || !statusText) return
    const find = () => {
      input.focus()
      input.select()
    }
    const unsubscribe = onCommand((command) => {
      if (command === 'find') find()
    })
    window.addEventListener(
      'keydown',
      (event) => {
        if (
          event.code === 'KeyF' &&
          (event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          !event.isComposing
        ) {
          event.preventDefault()
          find()
        }
      },
      { signal },
    )
    const rows = [...list.querySelectorAll('details')]
    const normalize = (text: string) => text.toLowerCase().replaceAll('ё', 'е')
    const texts = rows.map((row) => normalize(row.textContent))
    let previous: HTMLDetailsElement[] | undefined
    input.addEventListener(
      'input',
      () => {
        const query = normalize(input.value.trim())
        const terms = query.split(/\s+/)
        if (query && !previous) previous = rows.filter((row) => row.open)
        let count = 0
        rows.forEach((row, index) => {
          row.hidden = !terms.every((term) => texts[index].includes(term))
          if (!row.hidden) count++
          if (query) {
            row.removeAttribute('name')
            row.open = !row.hidden
          } else {
            row.open = !!previous?.includes(row)
            row.setAttribute('name', 'help')
          }
        })
        if (!query) previous = undefined
        list.scrollTop = 0
        emptyResult.hidden = !!count
        statusText.textContent = query ? 'Найдено: ' + count : ''
      },
      { signal },
    )
    input.addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'Enter' || e.isComposing) return
        e.preventDefault()
        const first = rows.find((row) => !row.hidden)
        if (first) {
          first.open = true
          first.querySelector('summary')?.focus()
        }
      },
      { signal },
    )
    return () => {
      unsubscribe()
    }
  }, [signal, onCommand])
  return (
    <main class="help">
      <div class="help-search">
        <Field
          controlRef={search}
          type="search"
          aria-label="Поиск по справке"
          placeholder="Поиск по справке…"
        />
        <small ref={status} role="status" />
      </div>
      <article ref={article}>
        {sections.map(([title, id, body], i) => (
          <details key={title} open={!i} name="help">
            <summary>{title}</summary>
            <p>{body}</p>
            <Button data-open={id} onClick={() => ipcRenderer.invoke('open', id)}>
              Открыть {params.titles[id]}
            </Button>
          </details>
        ))}
        <p ref={empty} class="help-empty" hidden>
          Ничего не найдено. Попробуйте другое слово или название приложения.
        </p>
      </article>
    </main>
  )
}
