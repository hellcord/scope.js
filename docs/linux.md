# Linux в приложениях Scope.js

Все приложения Scope.js работают с общей гостевой Linux. Для запуска команды в главном модуле и в окне используйте `import { exec } from 'std:process'`. Файловые операции доступны через `std:fs`. Можно делать несколько запросов параллельно, пока в окне работает процесс Node.js.

**Запускайте только доверенные пакеты.** Скрипты в главном модуле и в окнах получают доступ к общей файловой системе и процессам гостя сразу, без запросов разрешения. Это относится также к черновикам и HTML-приложениям. Изоляция DOM в iframe сохраняется.

## Файлы и рабочий каталог

```ts
import { pwd, cd } from 'std:process'
import { mkdir, readJSON, writeJSON, readdir } from 'std:fs'

const initial = pwd()
await mkdir('reports', { recursive: true })
await cd('reports')
try {
  await writeJSON('summary.json', { count: 3 }, 2)
  const report = await readJSON<{ count: number }>('summary.json')
  console.log(pwd(), report.count, await readdir('.'))
} finally {
  await cd(initial)
}
```

При запуске с рабочего стола начальный каталог — `/home/user`. При запуске через команду в терминале новый экземпляр наследует каталог вызывающего процесса. Фокусировка уже открытого окна сохраняет его рабочий каталог.

`pwd()` синхронно читает последнее подтверждённое значение. Вызов `await cd(path)` проверяет переход в гостевой Linux и возвращает управление после смены каталога. При ошибке сохраняется прежний путь. Главный модуль и окна одного экземпляра используют общий каталог. Изменения передаются между окнами через IPC. Для независимых операций в разных окнах удобнее использовать абсолютные пути.

Новые процессы `exec` и `spawn` наследуют рабочий каталог. В уже работающем Node.js можно синхронно вызвать `process.chdir(path)` и `process.cwd()`. Это меняет каталог только внутри этого дочернего процесса.

Все методы `std:fs` асинхронны. Работают с гостевой Linux, включая домашний каталог и доступные только для чтения системные приложения в `/apps`.

| Метод | Результат |
| --- | --- |
| `readFile(path)`, `readFile(path, 'utf8')`, `readText(path)` | Байты `Uint8Array` или текст UTF-8 |
| `writeFile(path, data)`, `appendFile(path, data)` | Запись или добавление строки, `Uint8Array` или `ArrayBuffer` |
| `readJSON<T>(path)`, `writeJSON(path, value, space?)` | Разбор или запись JSON. Тип `T` не проверяет данные при чтении |
| `readdir(path)` | Имена записей в каталоге, включая скрытые |
| `exists(path)`, `stat(path)` | Проверка существования или метаданные с `size`, `mode`, `mtimeMs`, `isFile()`, `isDirectory()` |
| `mkdir(path, { recursive: true })` | Создание каталога вместе с родительскими. Опции необязательны |
| `copyFile(from, to)`, `rename(from, to)` | Копирование файла или перемещение по указанному пути |
| `rm(path, options?)` | Удаление файла. Для дерева каталогов укажите `recursive: true`, для пропуска отсутствующего пути — `force: true` |

## Получение данных

```ts
import { exec, list, memory, isExecError } from 'std:process'
import { readdir, readJSON } from 'std:fs'

const [processes, ram, kernel, apps] = await Promise.all([
  list(),
  memory(),
  exec('uname', ['-srm']).text(),
  readdir('/apps'),
])

console.log(kernel.trim(), ram.used, ram.total)
console.table(processes.filter(p => p.user))
console.log(apps)
```

[Monitor](../apps/monitor.app/renderer.tsx) получает список процессов и статистику памяти за один внутренний запрос. Память указана в КиБ. У каждой записи есть PID, имя, состояние, UID, признак принадлежности пользователю, время старта из `/proc` и резидентная память. Перед завершением процесса Monitor сверяет PID с временем старта.

```ts
const config = await readJSON<{title: string}>('/apps/editor.app/manifest.json')
const files = await exec('ls', ['-1', '/apps']).lines()
const data = await exec('echo', ['[1,2,3]']).json<number[]>()
```

## ExecResponse

Для `exec` пакет `std:process` экспортирует типы `ExecOptions`, `ExecResponse`, `ExecResult`, `ExecError`. Встроенные системные окна работают в общем контексте рабочего стола и получают функцию через `ctx.linux.exec`.

`exec(file, args = [], options?)` запускает программу по имени или пути. Каждый элемент массива передаётся как один аргумент. Пробелы, `*` и `$HOME` остаются частью значения. Если параметров нет, достаточно `exec('pwd')`. Чтобы задать рабочий каталог, передайте `exec('pwd', [], { cwd: '/apps' })`.

Для пайпов и перенаправлений явно запустите оболочку, например `exec('sh', ['-c', 'ls /apps | sort'])`. Используйте для скрипта только доверенный текст. При переходе со старого API замените строки команд в `exec`, `execAsync`, `text` и `json` на имя программы и массив аргументов.

Вызов `exec` сразу возвращает `ExecResponse` — промис с дополнительными методами. Команда запускается один раз, даже если прочитать результат несколько раз.

```ts
const response = exec('node', ['--', 'scan.mjs', '/apps'], { cwd: '.' })
const result = await response
if (result.ok) {
  console.log(await response.text())
  console.log(await result.json())
} else {
  console.error(result.exitCode, result.signal, result.stderr)
}
```

После `await` доступны `ok`, `stdout`, `stderr`, `exitCode` и `signal`. Результат с ненулевым кодом выхода можно изучить напрямую. Методы чтения доступны как на промисе, так и на полученном результате.

| Метод | Что возвращает при успехе |
| --- | --- |
| `.check()` | Полный результат команды |
| `.text()` | Стандартный вывод без обрезки пробелов и переводов строк |
| `.lines()` | Строки с разделителями LF или CRLF. Внутренние пустые строки сохраняются, завершающий перевод строки не добавляет элемент |
| `.json<T>()` | Результат `JSON.parse`. Параметр типа TypeScript не проверяет структуру данных во время выполнения |

Все четыре метода возвращают промис и отклоняют его при неуспешном выходе команды. В этом случае даже `.json()` сообщает об ошибке команды до попытки разбора вывода.

```ts
try {
  const version = await exec('node', ['--version']).text()
  console.log(version.trim())
} catch (error) {
  if (!isExecError(error)) throw error
  console.error(error.kind, error.message, error.exitCode, error.stderr)
}
```

У `ExecError` есть три вида ошибок. `request` означает сбой самого запроса, включая неверные параметры. В этом случае отклоняется и исходный промис. `exit` означает ненулевой код выхода или остановку сигналом. `json` означает ошибку разбора успешного ответа. Доступны поля `stdout`, `stderr`, `exitCode`, `signal` и исходная причина `cause`, если она есть.

Через IPC передавайте уже прочитанные данные. При передаче результата как объекта сохраняются четыре поля вывода и статуса, а методы и геттер `ok` остаются в контексте вызова.

## Вызов из окна без своего обработчика IPC

В `main.js` создайте обычное окно.

```js
import { Window } from 'std:main'

await new Window().loadFile('view.js')
```

В `view.js` получите список по нажатию кнопки.

```js
import { readdir } from 'std:fs'

const button = document.createElement('button')
button.textContent = 'Прочитать /apps'
const output = document.createElement('pre')
document.body.append(button, output)

button.onclick = async () => {
  try {
    output.textContent = (await readdir('/apps')).join('\n')
  } catch (error) {
    output.textContent = error.message
  }
}
```

В обычном скрипте внутри HTML тот же объект доступен как `window.scopeApp.fs`. Компонент Preact может получить его через свойство `fs`.

## Постоянное соединение с Node.js

[Пример SHA-256](examples/digest.app/) запускает Node.js по первому нажатию кнопки и отправляет этому же процессу все следующие запросы. Для сборки проверенного архива выполните `npm run build`, затем `EXAMPLE_DIR=. node tests/linux-api.mjs`. Перетащите `digest.app.zip` на рабочий стол Scope.js. При повторном вычислении меняется хеш, а PID остаётся прежним.

В [главном модуле](examples/digest.app/main.ts) окно получает доступ к Linux. В [интерфейсе](examples/digest.app/view.tsx) вызовите `spawn` после действия пользователя. Если доступ нужен нескольким окнам, запустите процесс в `main.ts` через `spawn` из `std:process` и передавайте запросы из окон через IPC.

```js
import { spawn } from 'std:process'

const child = await spawn('node', ['--', 'worker.mjs'], { cwd: '.' })

let buffer = ''
child.stdout.on('data', chunk => {
  const lines = (buffer + chunk).split('\n')
  buffer = lines.pop()
  for (const line of lines) console.log(JSON.parse(line))
})
child.stderr.on('data', chunk => console.error(chunk))
child.on('exit', (code, signal) => console.log(code, signal))
child.stdin.write(JSON.stringify({ text: 'Привет' }) + '\n')
```

[Скрипт worker.mjs](examples/digest.app/worker.mjs) читает по одной строке JSON из стандартного ввода и отвечает строкой JSON. В одном фрагменте `stdout` могут прийти несколько ответов или только часть одного. Поэтому окно сохраняет незавершённую строку в буфере.

- `await spawn(file, args, options)` возвращает объект с PID гостевой Linux.
- `child.stdin.write(text)` отправляет строку без автоматического перевода строки. `child.stdin.end(text?)` закрывает ввод после последней записи. Пример завершает работу при закрытии ввода.
- `child.stdout` и `child.stderr` передают текст UTF-8. Для отписки используйте `off('data', listener)`.
- `child.kill()` отправляет SIGTERM, `child.kill('SIGKILL')` принудительно останавливает процесс. Дождитесь `await child.exited` для получения `{ exitCode, signal, error? }`. Номер сигнала или код выхода может быть `null`.
- Обычный `spawn` работает до завершения процесса или закрытия владельца. Чтобы ограничить время, передайте `timeoutMs`. Для `detached: true` действует лимит в 30 секунд по умолчанию. После закрытия окна его канал связи исчезает.

## Управление процессами

```ts
import { spawn, list, which, kill } from 'std:process'

const node = await which('node')
if (!node) throw Error('Node.js не найден')
const child = await spawn(node, ['--', 'worker.mjs'], { cwd: '.' })
const row = (await list()).find(item => item.pid === child.pid)
if (row) {
  console.log(row.name, row.memory)
  await kill(row)
}
const exit = await child.exited
```

- `which(name)` ищет исполняемый файл в PATH гостя и возвращает путь или `null`. Принимает имя без пути.
- `list()` возвращает массив `LinuxProcess[]`. Для одновременного чтения списка и статистики памяти используйте `Promise.all([list(), memory()])`.
- `kill(row, signal?)` сверяет время запуска процесса из снимка непосредственно перед отправкой сигнала. Передавайте строку из `list()`, если пользователь выбирает процесс из списка. Вариант `kill(pid)` получает свежий снимок и действует на текущего владельца PID.
- Доступны `SIGTERM` по умолчанию, `SIGINT`, `SIGKILL`, `SIGSTOP` и `SIGCONT`. Метод работает с пользовательскими процессами. Успешный вызов означает отправку сигнала. Для собственного дочернего процесса можно сразу вызвать `child.kill()` и дождаться `child.exited`.

## Готовое приложение на TypeScript

[Каталог приложений](examples/inventory.app/) показывает полный путь от нажатия кнопки до ответа Node.js. Для сборки ZIP и проверки в Chrome выполните из корня проекта после `npm run build` команду `EXAMPLE_DIR=. node tests/inventory.mjs`. Перетащите `inventory.app.zip` на рабочий стол Scope.js. Запустите распакованную программу двойным щелчком. Выберите «Прочитать из Linux». В списке появятся приложения из гостевой Linux.

1. [Окно списка](examples/inventory.app/list.tsx) запрашивает операцию `list` через `ipcRenderer.invoke`.
2. [Главный модуль](examples/inventory.app/main.ts) проверяет отправителя и задаёт пути. Затем вызывает `exec` для запуска Node.js.
3. [Скрипт Node.js](examples/inventory.app/scan.mjs) читает файлы с помощью `node:fs/promises` и возвращает JSON через stdout. Приложения из списка при этом не запускаются.
4. Поиск, выбор каталога и фильтрация по командам работают с полученными данными. Щелчок по строке отправляет `inspect`. Главный модуль находит запись в уже прочитанном списке и открывает [второе окно](examples/inventory.app/details.tsx). Повторное чтение с диска происходит только по кнопке «Обновить».

## Минимальный пример

В папке `~/apps/report.app/` создайте четыре файла. Начните с `manifest.json`.

```json
{
  "id": "report",
  "title": "Отчёт",
  "main": "main.js"
}
```

В `main.js` опишите конкретную операцию, которую может запросить окно.

```js
import { Window, ipcMain } from 'std:main'
import { exec } from 'std:process'

ipcMain.handle('report', async () => {
  const text = await exec('node', ['--', 'report.mjs', '/apps'], { cwd: '.' }).text()
  return text.trim()
})
await new Window().loadFile('view.jsx')
```

В `report.mjs` используйте обычный код Node.js.

```js
import { readdir } from 'node:fs/promises'

const names = await readdir(process.argv[2])
console.log(names.filter(name => name.endsWith('.app')).length)
```

В `view.jsx` запросите отчёт по нажатию кнопки.

```jsx
import { Button, Stack } from 'std:ui'
import { ipcRenderer } from 'std:renderer'
import { useState } from 'preact/hooks'

export default function Report() {
  const [message, show] = useState('')
  async function run() {
    try {
      show('Приложений в /apps — ' + await ipcRenderer.invoke('report'))
    } catch (error) {
      show(error.message)
    }
  }
  return <Stack>
    <Button onClick={run}>Посчитать приложения</Button>
    <output>{message}</output>
  </Stack>
}
```

## Методы Linux в главном модуле и окне

| Метод | Результат |
| --- | --- |
| `list()` | Список процессов Linux. |
| `memory()` | Общая, доступная и занятая память в КиБ (`total`, `available`, `used`). Читает только `/proc/meminfo`. |
| `exec(file, args?, options?)` | Возвращает [ExecResponse](#execresponse). Для совместимости сохранены `linux.exec`, `linux.execAsync` и `linux.execFile`. |
| `linux.text(file, args?, options?)` | Возвращает stdout без обрезки пробелов. При ненулевом коде выхода отклоняет промис с сообщением из stderr. |
| `linux.json<T>(file, args?, options?)` | Разбирает JSON из stdout успешной команды. |
| `linux.readJSON<T>(path)` | Читает JSON из файла. |
| `spawn(file, args = [], options = {})` | Запускает процесс и открывает каналы ввода и вывода. |
| `linux.readText(path)` | Читает UTF-8 через `cat`. Возвращает строку, при ошибке отклоняет промис. |
| `linux.readDir(path)` | Возвращает имена непосредственных дочерних файлов и каталогов через `find`, включая скрытые имена. |

Относительные пути отсчитываются от рабочего каталога экземпляра. Тильда в путях не раскрывается.

Параметр `options.cwd` принимает абсолютный путь в Linux. Значение `'.'` выбирает папку пользовательского пакета. По умолчанию используется текущий каталог приложения. Параметр `options.timeoutMs` задаёт лимит выполнения от 1 до 30 000 мс. По умолчанию для `exec` действует лимит 30 000 мс. Запуск Linux в лимит не входит. Используйте `.check()`, если неуспешный выход должен прервать выполнение кода. При ошибке запуска промис отклоняется.

Команды одного экземпляра приложения могут выполняться одновременно. Каждая команда работает в своей группе cgroup v2. При выходе команды, тайм-ауте или отмене система завершает оставшиеся процессы группы. Запрос окна отменяется при его закрытии или замене документа, запрос главного модуля — при закрытии последнего окна экземпляра.

Если команда должна пережить закрытие приложения, передайте `{ detached: true }` третьим аргументом `exec` или `spawn`. У `exec` промис по-прежнему ожидает выхода команды. Лимит времени сохраняется, перезагрузка страницы останавливает виртуальную машину.

Лимит составляет 1 МиБ отдельно на каждый поток вывода за всё время работы. Для `spawn` очередь записи в стандартный ввод также ограничена 1 МиБ.
