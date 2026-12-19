import { on } from 'std:events'
import { notify } from 'app:panel'

export async function install(report: import('../main.ts').Report) {
  if (!('serviceWorker' in navigator)) return
  const sw = navigator.serviceWorker
  try {
    if (import.meta.env.DEV) {
      await sw.register('/registry-worker.js')
      return
    }
    const registration = await sw.register('/sw.js', { updateViaCache: 'none' })
    let offered = false
    on('started', ({ id }) => {
      if (id === 'panel' && offered) offer()
    })
    function offer() {
      offered = true
      const time = document.querySelector('#bar time')
      if (!time) return
      if (document.querySelector('#update')) return
      const button = document.createElement('button')
      button.id = 'update'
      button.textContent = 'Обновить Scope.js'
      button.title = 'Обновить все приложения. Сеансы Bash и Node.js завершатся.'
      button.onclick = () => {
        if (registration.waiting) registration.waiting.postMessage('update')
        else location.reload()
      }
      time.before(button)
    }
    let controlled = !!sw.controller
    sw.addEventListener('controllerchange', () => {
      if (controlled) location.reload()
      controlled = true
    })
    if (registration.waiting) offer()
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed' && sw.controller) offer()
      })
    })
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) registration.update().catch(() => {})
    })
    if (!crossOriginIsolated && !controlled) {
      report('Установка приложений…')
      await Promise.race([sw.ready, new Promise((_, reject) => setTimeout(reject, 12000))])
      if (!sw.controller)
        await new Promise((resolve) => sw.addEventListener('controllerchange', resolve, { once: true }))
      return 'reload'
    }
  } catch {
    notify('Не удалось сохранить оболочку для работы без сети')
  }
}
