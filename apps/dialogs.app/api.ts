import { h, render } from 'preact'
import { Prompt } from './renderer.tsx'
import { $ } from 'std:dom'
import './dialogs.css'

let queue: Promise<unknown> = Promise.resolve()
export function enqueue<T>(open: () => Promise<T>) {
  const request = queue.then(open)
  queue = request.catch(() => {})
  return request
}
export type PromptOptions<T> = {
  signal?: AbortSignal
  title?: string
  value?: string
  message?: string
  accept?: string
  danger?: boolean
  validate?: (value: string) => string | void
  selectStem?: boolean
  symbol?: string
  info?: boolean
  placeholder?: string
  task?: (name: string, signal: AbortSignal, status: (text: string) => void) => Promise<T>
}
const show = <T>(options: PromptOptions<T>) => enqueue(() => present<T>(options))
function present<T>({
  signal,
  title = '',
  value,
  message,
  accept = 'Готово',
  danger,
  validate,
  selectStem,
  symbol,
  info,
  task,
  placeholder,
}: PromptOptions<T>) {
  return new Promise<T | string | boolean | null>((resolve) => {
    if (signal?.aborted) return resolve(null)
    const box = document.createElement('dialog')
    box.className = 'scope-dialog'
    box.setAttribute('aria-labelledby', 'dialog-title')
    render(h(Prompt, { title, symbol, danger, message, info, value, placeholder, accept }), box)
    if (message) box.setAttribute('aria-describedby', 'dialog-message')
    const input = $<HTMLInputElement>('input', box)
    const error = $('small', box)
    const submit = $<HTMLButtonElement>('[type=submit]', box)
    const cancel = $('div button', box)
    let active: AbortController | undefined
    const abort = () => finish(null)
    signal?.addEventListener('abort', abort)
    function finish(answer: T | string | boolean | null) {
      signal?.removeEventListener('abort', abort)
      active?.abort()
      box.close()
      render(null, box)
      box.remove()
      resolve(answer)
    }
    box.oncancel = (e) => {
      e.preventDefault()
      finish(null)
    }
    cancel.onclick = $('header button', box).onclick = () => finish(null)
    input.oninput = () => {
      error.textContent = ''
      input.removeAttribute('aria-invalid')
    }
    $('form', box).onsubmit = async (e) => {
      e.preventDefault()
      if (active) return
      if (input.hidden) return finish(true)
      const name = input.value.trim()
      const reason = !name ? placeholder || 'Введите название' : validate?.(name)
      if (reason) {
        error.textContent = reason
        input.setAttribute('aria-invalid', 'true')
        input.focus()
        return
      }
      if (!task) return finish(name)
      active = new AbortController()
      input.disabled = submit.disabled = true
      error.textContent = ''
      try {
        const result = await task(name, active.signal, (status) => (submit.textContent = status))
        if (!active.signal.aborted) finish(result)
      } catch (e) {
        if (active.signal.aborted) return
        active = undefined
        input.disabled = submit.disabled = false
        submit.textContent = accept
        error.textContent = e instanceof Error ? e.message : String(e)
        input.focus()
      }
    }
    document.body.append(box)
    box.showModal()
    if (input.hidden) (danger ? cancel : submit).focus()
    else {
      input.focus()
      const start = task ? 0 : input.value.lastIndexOf('/') + 1
      const end = input.value.lastIndexOf('.')
      input.setSelectionRange(start, selectStem && end > start ? end : input.value.length)
    }
  })
}
type AskOptions<T> = Omit<PromptOptions<T>, 'title' | 'value'>
export function ask<T>(
  title: string,
  value: string,
  options: AskOptions<T> & Required<Pick<PromptOptions<T>, 'task'>>,
): Promise<T | null>
export function ask(
  title: string,
  value?: string,
  options?: Omit<AskOptions<string>, 'task'>,
): Promise<string | null>
export function ask<T>(title: string, value = '', options: AskOptions<T> = {}) {
  return show({ accept: 'Создать', ...options, title, value })
}
export const approve = (title: string, accept = 'Удалить', message = '', danger = true) =>
  show({ title, accept, message, danger }).then(Boolean)
export const details = (title: string, message: string, symbol = 'FileText') =>
  show({ title, message, symbol, accept: 'Готово', info: true })

// A folder prompt belongs to the active picker, so it must bypass the queue.
export async function nestedPrompt(options: PromptOptions<string>) {
  const result = await present(options)
  return typeof result === 'string' ? result : null
}

export function connect({ title, signal }: { title: string; signal: AbortSignal }) {
  const caption = (text: unknown) => title + ' · ' + String(text ?? '').slice(0, 120)
  return {
    ask: (text: string, value = '') =>
      ask(caption(text), String(value ?? '').slice(0, 1024), { signal, accept: 'Готово' }),
    approve: (text: string) =>
      show({ signal, title: caption(text), accept: 'Подтвердить' }).then(Boolean),
    async details(text: string, message = '') {
      await show({
        signal,
        title: caption(text),
        message: String(message ?? '').slice(0, 3000),
        symbol: 'FileText',
        info: true,
      })
    },
  }
}
