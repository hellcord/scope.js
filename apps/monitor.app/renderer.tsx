import type { SystemWindow } from 'std:windows'
import './monitor.css'
import { listProcesses, terminate } from 'std:processes'
import { runtime, snapshot as readSnapshot } from 'std:linux'
import { getWindow } from 'std:windows'
import { names, serviceNames } from 'std:catalog'
import { AppIcon, Icon } from 'std:glyphs'
import { Button, Field } from 'std:ui'
import { X } from 'lucide'
import { createPortal } from 'preact/compat'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { $ } from 'std:dom'
import { emit } from 'std:events'
import { notify } from 'app:panel'
import type { LinuxProcess } from 'std:process'

const states: Record<string, string> = {
  R: 'Работает',
  S: 'Ожидание',
  I: 'Ожидание',
  D: 'Ввод-вывод',
  T: 'Пауза',
  Z: 'Завершён',
}
const amount = (kb?: number) =>
  kb == null
    ? '—'
    : kb < 1024
      ? kb + ' КБ'
      : (kb / 1024).toLocaleString('ru', { maximumFractionDigits: 1 }) + ' МБ'

type Row =
  | (ReturnType<typeof listProcesses>[number] & {
      name: string
      state?: never
      memory?: never
      user?: never
    })
  | (LinuxProcess & { id?: never; app?: never })

export type Controller = {
  activated: () => void
  commands: { find(): void; reload(): void }
}

const filters = [
  ['all', 'Все', 'Все процессы'],
  ['apps', 'Приложения', 'Приложения'],
  ['linux', 'Linux', 'Linux'],
] as const
const fields = [
  ['name', 'Процесс'],
  ['pid', 'PID'],
  ['memory', 'Память'],
] as const

export default function Monitor({
  root,
  bar,
  ctx,
  controls,
  listen,
  signal,
  linux: guest,
}: SystemWindow) {
  const search = useRef<HTMLInputElement>(null)
  const [searchText, setSearchText] = useState('')
  const [mode, setMode] = useState(() => ctx.read('filter', 'all'))
  const [sort, setSort] = useState<(typeof fields)[number][0] | ''>('')
  const [order, setOrder] = useState(1)
  const [snapshot, setSnapshot] = useState<Awaited<ReturnType<typeof readSnapshot>> | null>(null)
  const [failure, setFailure] = useState('')
  const [, redraw] = useState(0)
  const busy = useRef(false)
  async function refresh() {
    if (
      busy.current ||
      signal.aborted ||
      root.closest<HTMLElement>('.window')?.hidden ||
      document.hidden
    )
      return
    busy.current = true
    try {
      const next = runtime.state === 'ready' ? await readSnapshot(signal) : null
      if (signal.aborted) return
      setSnapshot(next)
      setFailure('')
      redraw((value) => value + 1)
    } catch (error) {
      if (signal.aborted) return
      setSnapshot(null)
      setFailure(error instanceof Error ? error.message : String(error))
    } finally {
      busy.current = false
    }
  }
  useLayoutEffect(() => {
    const draw = () => {
      if (!signal.aborted) redraw((value) => value + 1)
    }
    listen('processes', draw)
    listen('focus-window', draw)
    listen('linux', refresh)
    Object.assign(controls, {
      activated: refresh,
      commands: { find: () => search.current?.select(), reload: refresh },
    })
    const timer = setInterval(refresh, 1500)
    refresh()
    return () => clearInterval(timer)
  }, [])
  async function stop(row: Row) {
    if (row.id !== undefined) return terminate(row.id)
    try {
      await guest.kill(row)
    } catch (error) {
      if (!signal.aborted) notify(error instanceof Error ? error.message : String(error))
    }
    refresh()
  }
  const apps = listProcesses()
  const linux = new Map(snapshot?.processes.map((row) => [row.pid, row]))
  let items: Row[] = apps.map((app) => {
    if (app.pid) linux.delete(app.pid)
    return { ...app, name: names[app.app] || serviceNames[app.app] || app.id }
  })
  if (mode === 'linux') items = []
  if (mode !== 'apps') items.push(...linux.values())
  const query = searchText.trim().toLowerCase()
  if (query)
    items = items.filter((row) =>
      [row.name, row.id, row.pid].some((v) => v != null && String(v).toLowerCase().includes(query)),
    )
  const field = sort
  if (field)
    items.sort((a, b) =>
      a[field] == null
        ? b[field] == null
          ? 0
          : 1
        : b[field] == null
          ? -1
          : order *
            (field === 'name' ? a.name.localeCompare(b.name) : Number(a[field]) - Number(b[field])),
    )

  return (
    <>
      {createPortal(
        <Field
          type="search"
          controlRef={search}
          aria-label="Найти процесс"
          placeholder="Имя или PID"
          value={searchText}
          onValueChange={setSearchText}
        />,
        $('.tools', bar),
      )}
      <nav>
        {filters.map(([id, text, label]) => (
          <Button
            key={id}
            action={id}
            label={label}
            aria-pressed={mode === id}
            onClick={() => {
              setMode(id)
              ctx.save('filter', id)
            }}
          >
            {text}
          </Button>
        ))}
      </nav>
      <div class="process-head">
        {fields.map(([id, name]) => (
          <button
            key={id}
            data-sort={id}
            title={id === 'memory' ? 'Резидентная память процесса Linux' : undefined}
            aria-label={name + (sort === id ? (order === 1 ? ', по возрастанию' : ', по убыванию') : '')}
            data-direction={sort === id ? (order === 1 ? ' ↑' : ' ↓') : ''}
            onClick={() => {
              setOrder(sort === id ? -order : id === 'memory' ? -1 : 1)
              setSort(id)
            }}
          >
            {name}
          </button>
        ))}
        <span>Состояние</span>
      </div>
      <div class="process-list">
        {items.map((row) => {
          const { id, app, name, pid, state, memory, user } = row
          const service = id && Object.hasOwn(serviceNames, id)
          const status = service
            ? 'Служба'
            : id
              ? getWindow(id)?.minimized
                ? 'Свёрнуто'
                : 'Открыто'
              : states[state ?? ''] || state
          const canStop = id || (user && pid && pid > 1 && state !== 'Z' && name !== 'kwtty')
          return (
            <div
              key={row.id === undefined ? pid + '-' + row.start : row.task}
              data-process={id || 'pid-' + pid}
            >
              {id && !service ? (
                <button
                  data-action="show"
                  title={'Перейти к окну · ' + id}
                  onClick={() => emit('control', ['focus', id])}
                >
                  <AppIcon id={app ?? id} />
                  <span>{name}</span>
                  {app !== id && <small>{id}</small>}
                </button>
              ) : (
                <div>
                  {service ? <AppIcon id={app ?? id} /> : <Icon name="SquareTerminal" />}
                  <span>{name}</span>
                </div>
              )}
              <code>{pid ?? '—'}</code>
              <span>{amount(memory)}</span>
              <span class="process-state">{status}</span>
              {canStop && (
                <Button action="end" label={'Завершить ' + name} icon={X} onClick={() => stop(row)} />
              )}
            </div>
          )
        })}
        {!items.length && <p role="status">{query ? 'Ничего не найдено' : 'Нет процессов'}</p>}
      </div>
      <footer>
        <span>Процессов · {items.length}</span>
        <span>
          {failure ||
            (snapshot
              ? 'Linux · ' + amount(snapshot.memory.used) + ' из ' + amount(snapshot.memory.total)
              : runtime.message)}
        </span>
      </footer>
    </>
  )
}
