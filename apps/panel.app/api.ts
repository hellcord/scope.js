import { $ } from 'std:dom'

let timeout: number
export function notify(message: string) {
  const toast = $('#toast')
  toast.hidden = false
  toast.textContent = message
  clearTimeout(timeout)
  timeout = setTimeout(() => (toast.hidden = true), 4200)
}

export function connect({ title }: { title: string }) {
  return {
    notify(message: string) {
      if (typeof message !== 'string' || !message.trim()) throw Error('Введите текст уведомления')
      notify(title + ' · ' + message.slice(0, 400))
    },
  }
}
