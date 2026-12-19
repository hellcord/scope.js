import { pins, movePin } from './api.ts'
export function dockGestures(root: HTMLElement, signal: AbortSignal) {
  let dragged: string | undefined | null, target: HTMLElement | null
  function highlight(button: HTMLElement | null = null) {
    target?.classList.remove('dock-target')
    target = button
    target?.classList.add('dock-target')
  }
  root.addEventListener(
    'dragstart',
    (e) => {
      dragged = (e.target as Element).closest('button')?.dataset.id
      if (!dragged || !e.dataTransfer) return
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('application/x-scope-dock', dragged)
    },
    { signal },
  )
  root.addEventListener(
    'dragover',
    (e) => {
      if (!dragged) return
      e.preventDefault()
      highlight((e.target as Element).closest('button'))
    },
    { signal },
  )
  root.addEventListener(
    'dragleave',
    (e) => {
      if (!root.contains(e.relatedTarget as Node | null)) highlight()
    },
    { signal },
  )
  root.addEventListener(
    'drop',
    (e) => {
      if (!dragged) return
      e.preventDefault()
      const ids = pins()
      const dest = ids.indexOf((e.target as Element).closest('button')?.dataset.id ?? '')
      movePin(dragged, dest)
      highlight()
      dragged = null
    },
    { signal },
  )
  window.addEventListener(
    'dragend',
    () => {
      highlight()
      dragged = null
    },
    { signal },
  )
  root.addEventListener(
    'wheel',
    (e) => {
      if (!e.deltaY || e.deltaX || e.ctrlKey || root.scrollWidth <= root.clientWidth) return
      e.preventDefault()
      root.scrollLeft += e.deltaY
    },
    { signal, passive: false },
  )
}
