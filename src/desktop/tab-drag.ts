// A tab leaves its strip only on release. Ordinary clicks and lateral drags stay local.
export function detachable(
  strip: HTMLElement,
  selector: string,
  detach: (tab: HTMLElement, point: { x: number; y: number }) => void,
  signal: AbortSignal,
) {
  function start(event: PointerEvent) {
    if (!(event.target instanceof Element) || !event.isPrimary) return
    const tab = event.target.closest<HTMLElement>(selector)
    if (!tab || event.button || event.target.closest('i')) return
    const bounds = strip.getBoundingClientRect()
    const outside = (e: PointerEvent) =>
      e.clientY < bounds.top - 12 ||
      e.clientY > bounds.bottom + 12 ||
      e.clientX < bounds.left - 12 ||
      e.clientX > bounds.right + 12
    const ghost = document.createElement('div')
    ghost.className = 'tab-ghost'
    ghost.textContent = tab.title || tab.textContent
    const drag = new AbortController()
    const options = { signal: drag.signal, capture: true }
    function hide() {
      if (!ghost.isConnected) return
      ghost.remove()
      document.body.classList.remove('dragging')
    }
    function cancel() {
      drag.abort()
      hide()
    }
    tab.setPointerCapture(event.pointerId)
    signal.addEventListener('abort', cancel, options)
    // Removed tabs lose capture on the document, not on the original button.
    for (const type of ['lostpointercapture', 'pointercancel'] as const) {
      document.addEventListener(
        type,
        (e) => {
          if (e.pointerId === event.pointerId) cancel()
        },
        options,
      )
    }
    tab.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId !== event.pointerId) return
        if (!outside(e)) return hide()
        if (!ghost.isConnected) {
          document.body.classList.add('dragging')
          document.body.append(ghost)
        }
        ghost.style.transform = 'translate(' + (e.clientX + 10) + 'px,' + (e.clientY + 10) + 'px)'
      },
      options,
    )
    document.addEventListener(
      'pointerup',
      (e) => {
        if (e.pointerId !== event.pointerId) return
        cancel()
        if (strip.contains(tab) && outside(e)) detach(tab, { x: e.clientX, y: e.clientY })
      },
      options,
    )
    window.addEventListener('blur', cancel, { signal: drag.signal })
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape') cancel()
      },
      options,
    )
  }
  strip.addEventListener('pointerdown', start, { signal })
}
