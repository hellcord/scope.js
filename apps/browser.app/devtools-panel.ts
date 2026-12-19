import { $, action } from 'std:dom'
import { read, save } from 'std:storage'

export function createPanel(
  el: HTMLElement,
  current: () => import('./renderer.tsx').Tab,
  persist: () => void,
  signal: AbortSignal,
  setRight: (right: boolean) => void,
) {
  const panel = $('.devtools', el)
  const viewport = $('.viewport', el)
  const split = $('.split', panel)
  const toggleButton = action(el, 'devtools')
  const dockButton = action(el, 'dockTools')
  const sizes = { bottom: read('devHeight', 0.42), right: read('devWidth', 0.46) }
  let side: keyof typeof sizes = read<string>('devSide', 'bottom') === 'right' ? 'right' : 'bottom'
  const state = $('.devtools-status', panel)
  const retry = $<HTMLButtonElement>('button', state)
  retry.onclick = () => current().inspection?.retry()

  // CSS minimums constrain the actual panel on small screens. Keyboard
  // adjustments must start at the visible divider, not the saved preference.
  function visibleSize() {
    const axis = side === 'right' ? 'width' : 'height'
    const total = viewport.getBoundingClientRect()[axis]
    return total ? panel.getBoundingClientRect()[axis] / total : sizes[side]
  }
  function announce() {
    if (!panel.hidden) split.setAttribute('aria-valuenow', String(Math.round(visibleSize() * 100)))
  }
  const resize = new ResizeObserver(announce)
  resize.observe(panel)
  resize.observe(viewport)
  signal.addEventListener(
    'abort',
    () => {
      resize.disconnect()
      if (split.onpointermove) document.body.classList.remove('dragging')
    },
    { once: true },
  )
  function size(value: number) {
    sizes[side] = Math.min(0.85, Math.max(0.15, value))
    panel.style.flexBasis = sizes[side] * 100 + '%'
  }
  function remember() {
    save(side === 'right' ? 'devWidth' : 'devHeight', sizes[side])
  }
  function layout() {
    const right = side === 'right'
    viewport.classList.toggle('dock-right', right)
    setRight(right)
    split.setAttribute('aria-orientation', right ? 'vertical' : 'horizontal')
    split.setAttribute('aria-valuemin', '15')
    split.setAttribute('aria-valuemax', '85')
    size(sizes[side])
  }
  layout()
  split.onpointerdown = (e) => {
    if (e.button !== 0) return
    split.setPointerCapture(e.pointerId)
    document.body.classList.add('dragging')
    const r = viewport.getBoundingClientRect()
    split.onpointermove = (p) =>
      size(side === 'right' ? (r.right - p.clientX) / r.width : (r.bottom - p.clientY) / r.height)
    split.onlostpointercapture = () => {
      split.onpointermove = null
      document.body.classList.remove('dragging')
      remember()
    }
  }
  split.onkeydown = (e) => {
    const arrows = side === 'right' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']
    const index = arrows.indexOf(e.key)
    if (index < 0) return
    e.preventDefault()
    size(visibleSize() + (index ? -0.05 : 0.05))
    announce()
    remember()
  }
  split.ondblclick = () => {
    size(side === 'right' ? 0.46 : 0.42)
    remember()
  }

  function show() {
    const tab = current()
    const available = !!tab.local && !tab.error
    const open = available && tab.dev
    toggleButton.disabled = !available
    toggleButton.title = available
      ? 'DevTools (F12)'
      : 'DevTools доступны для локальных файлов и localhost'
    toggleButton.setAttribute('aria-label', toggleButton.title)
    toggleButton.setAttribute('aria-pressed', String(!!open))
    toggleButton.classList.toggle('active', !!open)
    dockButton.hidden = panel.hidden = !open
    const inspector = tab.inspection
    for (const frame of panel.querySelectorAll('iframe')) frame.hidden = frame !== inspector?.frame
    if (!open) return
    state.hidden = !!inspector?.ready
    retry.hidden = !inspector?.error
    $('span', state).textContent = inspector?.error || 'Подключение DevTools…'
    inspector?.show()
  }
  function toggle() {
    const tab = current()
    if (toggleButton.disabled) return
    tab.dev = !tab.dev
    show()
    persist()
  }
  function dock() {
    side = side === 'bottom' ? 'right' : 'bottom'
    layout()
    save('devSide', side)
  }
  return { panel, show, toggle, dock, persist }
}
