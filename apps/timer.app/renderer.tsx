import type { WindowProps } from 'std:renderer'
import { Button, NumberField } from 'std:ui'
import { useMemo, useReducer, useLayoutEffect } from 'preact/hooks'
import './timer.css'

const digits = (n: number) => String(n).padStart(2, '0')
function clock(seconds: number) {
  const hours = Math.floor(seconds / 3600)
  return (
    (hours ? digits(hours) + ':' : '') +
    digits(Math.floor(seconds / 60) % 60) +
    ':' +
    digits(seconds % 60)
  )
}

export default function Timer({ params, signal, ipcRenderer }: WindowProps<{ reportStatus?: boolean }>) {
  const [, redraw] = useReducer((n) => n + 1, 0)
  const timer = useMemo(
    () =>
      createTimer(
        () => redraw(null),
        (text, done) => {
          if (params?.reportStatus) void ipcRenderer.invoke('status', text, done)
        },
      ),
    [],
  )
  useLayoutEffect(() => {
    document.documentElement.classList.add('timer')
    document.body.classList.add('body')
    document.addEventListener('visibilitychange', timer.tick, { signal })
    return timer.stop
  }, [])
  return timer.view()
}

function createTimer(redraw: () => void, report: (text: string, done: boolean) => void) {
  let watch = false,
    phase: 'idle' | 'running' | 'paused' | 'done' = 'idle',
    elapsed = 0,
    since = 0,
    timeout: number | undefined,
    lastStatus: string | undefined
  let minutes: number | null = 5,
    seconds: number | null = 0,
    laps: string[] = []
  const duration = () => (Number(minutes) * 60 + Number(seconds)) * 1000
  // Count down across sleep, but measure laps with a monotonic clock.
  const now = () => (watch ? performance.now() : Date.now())
  const measured = () => elapsed + (phase === 'running' ? Math.max(0, now() - since) : 0)
  function tick() {
    clearTimeout(timeout)
    const time = measured()
    const left = Math.max(0, duration() - time)
    if (!watch && phase === 'running' && !left) {
      elapsed = duration()
      phase = 'done'
    }
    const value = clock(watch ? Math.floor(time / 1000) : Math.ceil(left / 1000))
    const text = phase === 'idle' ? '' : (phase === 'paused' ? 'Ⅱ ' : '') + value
    if (text !== lastStatus) {
      lastStatus = text
      report(text, phase === 'done')
    }
    redraw()
    if (phase === 'running') {
      const delay = watch ? 1000 - (time % 1000) : left % 1000 || 1000
      timeout = setTimeout(tick, Math.ceil(delay))
    }
  }
  function valid() {
    const inRange = (v: number | null, max: number) =>
      v !== null && Number.isInteger(v) && v >= 0 && v <= max
    return inRange(minutes, 999) && inRange(seconds, 59) && duration() > 0
  }
  function reset() {
    elapsed = 0
    phase = 'idle'
    laps = []
    tick()
  }
  function toggle(event: Event) {
    event.preventDefault()
    if (phase === 'running') {
      elapsed = measured()
      if (!watch && elapsed >= duration()) return tick()
      phase = 'paused'
    } else {
      if (phase === 'done') elapsed = 0
      since = now()
      phase = 'running'
    }
    tick()
  }
  function lap() {
    const time = Math.floor(measured())
    laps.unshift(clock(Math.floor(time / 1000)) + '.' + digits(Math.floor((time % 1000) / 10)))
    tick()
    const list = document.querySelector('ol')
    if (list) list.scrollTop = 0
  }
  function view() {
    const time = measured()
    const value = clock(
      watch ? Math.floor(time / 1000) : Math.ceil(Math.max(0, duration() - time) / 1000),
    )
    const running = phase === 'running'
    const locked = running || phase === 'paused'
    const invalid = !watch && !valid()
    const labels = { idle: 'Старт', running: 'Пауза', paused: 'Продолжить', done: 'Повторить' }
    return (
      <>
        <div class="timer-mode" role="group" aria-label="Режим">
          {['Таймер', 'Секундомер'].map((title, i) => (
            <Button
              key={title}
              disabled={locked}
              aria-pressed={watch === !!i}
              onClick={() => {
                if (watch === !!i) return
                watch = !!i
                reset()
              }}
            >
              {title}
            </Button>
          ))}
        </div>
        <div role="timer">{invalid ? '––:––' : value}</div>
        <div role="status">
          {invalid
            ? 'Укажите минуты от 0 до 999 и секунды от 0 до 59'
            : phase === 'done'
              ? 'Время вышло'
              : phase === 'paused'
                ? 'На паузе'
                : ''}
        </div>
        <form onSubmit={toggle}>
          <div class="duration" hidden={watch}>
            <label>
              <NumberField
                disabled={watch || locked}
                min="0"
                max="999"
                required
                value={minutes}
                aria-label="Минуты"
                onValueChange={(number) => {
                  minutes = number
                  reset()
                }}
              />{' '}
              мин
            </label>
            <label>
              <NumberField
                disabled={watch || locked}
                min="0"
                max="59"
                required
                value={seconds}
                aria-label="Секунды"
                onValueChange={(number) => {
                  seconds = number
                  reset()
                }}
              />{' '}
              с
            </label>
          </div>
          <div class="timer-buttons">
            <Button type="submit" disabled={invalid} onClick={toggle}>
              {labels[phase]}
            </Button>
            <Button
              type="button"
              class="scope-button lap"
              hidden={!watch}
              disabled={!running}
              onClick={lap}
            >
              Отсечка
            </Button>
            <Button
              type="button"
              class="scope-button reset"
              disabled={watch && phase === 'idle'}
              onClick={() => {
                if (invalid) {
                  minutes = 5
                  seconds = 0
                }
                reset()
              }}
            >
              Сброс
            </Button>
          </div>
        </form>
        <ol aria-label="Отсечки" hidden={!watch} reversed>
          {laps.map((lap, i) => (
            <li key={laps.length - i}>{lap}</li>
          ))}
        </ol>
      </>
    )
  }
  return {
    view,
    tick,
    stop() {
      clearTimeout(timeout)
    },
  }
}
