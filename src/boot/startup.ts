export {}
const splash = document.querySelector<HTMLElement>('#startup')!
const status = splash.querySelector('[role=status]')!
const retry = splash.querySelector('a')!
const desktop = splash.querySelector('button')!
const track = splash.querySelector<HTMLElement>('.track')!
let slow: number | undefined
function report(message: string, percent?: number) {
  clearTimeout(slow)
  retry.hidden = true
  status.textContent = message
  track.classList.toggle('measured', percent !== undefined)
  if (percent !== undefined) track.style.setProperty('--progress', percent + '%')
  slow = setTimeout(() => (retry.hidden = false), 20000)
}

function failure(message: string) {
  clearTimeout(slow)
  track.hidden = true
  status.textContent = message
  retry.hidden = false
}

function recover(message: string) {
  failure(message || 'Не удалось запустить Linux')
  desktop.hidden = false
  return new Promise<void>((resolve) =>
    desktop.addEventListener('click', () => resolve(), { once: true }),
  )
}

try {
  report('Загрузка системы…')
  const { initialize } = await import('../main.ts')
  if ((await initialize(report, recover)) === 'reload') {
    location.reload()
  } else {
    if (!track.hidden) await new Promise((resolve) => setTimeout(resolve, 600))
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      await splash.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 300,
        easing: 'ease-in-out',
      }).finished
    }
    splash.remove()
  }
} catch (error) {
  console.error(error)
  desktop.hidden = true
  failure('Не удалось запустить Scope.js')
} finally {
  clearTimeout(slow)
}
