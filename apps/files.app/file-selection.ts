// Selection belongs to one view. Paths survive redraws, DOM nodes do not.
export function fileSelection(rows: () => Element[], changed: (count?: number) => void = () => {}) {
  let selected = new Set<string>(),
    anchor: string | null | undefined,
    lastTap: { key: string; time: number } | null = null
  const path = (row: Element) => row.getAttribute('data-entry')!
  const primary = (row: Element) =>
    row instanceof HTMLButtonElement ? row : row.querySelector('button')
  function sync(items = rows()) {
    const visible = new Set<string>()
    for (const row of items) {
      const active = selected.has(path(row))
      if (active) visible.add(path(row))
      row.classList.toggle('selected', active)
      const button = primary(row)
      if (button && button.ariaPressed !== String(active))
        button.setAttribute('aria-pressed', String(active))
    }
    selected = visible
    if (!items.some((row) => path(row) === anchor)) anchor = null
    changed(selected.size)
  }
  function reset(value?: string) {
    selected = new Set(value ? [value] : [])
    anchor = value
    lastTap = null
  }
  function choose(
    row: Element,
    event: Partial<Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>> = {},
  ) {
    const key = path(row)
    const additive = event.metaKey || event.ctrlKey
    if (event.shiftKey && anchor) {
      const keys = rows().map(path)
      const i = keys.indexOf(anchor),
        j = keys.indexOf(key)
      if (i >= 0 && j >= 0) {
        if (!additive) selected.clear()
        for (const key of keys.slice(Math.min(i, j), Math.max(i, j) + 1)) selected.add(key)
      }
    } else if (additive) {
      if (selected.has(key)) selected.delete(key)
      else selected.add(key)
      anchor = key
    } else reset(key)
    sync()
  }
  function click(row: Element, e: MouseEvent & { pointerType?: string }) {
    const key = path(row)
    const touch = e.pointerType === 'touch'
    const double = lastTap?.key === key && (touch ? e.timeStamp - lastTap.time < 450 : e.detail === 2)
    choose(row, e)
    lastTap =
      !double && e.detail && !e.shiftKey && !e.ctrlKey && !e.metaKey ? { key, time: e.timeStamp } : null
    return !e.shiftKey && !e.metaKey && !e.ctrlKey && (double || e.detail === 0)
  }
  function context(row?: Element | null) {
    if (!row) {
      reset()
      sync()
    } else if (!selected.has(path(row))) choose(row)
    return [...selected]
  }
  function move(row: Element | null | undefined, e: KeyboardEvent) {
    if (!row) return
    if (e.shiftKey && !anchor)
      anchor = (e.target as Element).closest<HTMLElement>('[data-entry]')?.dataset.entry
    choose(row, e)
    primary(row)?.focus()
  }
  function key(e: KeyboardEvent, row: Element | null | undefined, linear = true) {
    if (e.altKey || (e.target as Element).closest('input,textarea,[contenteditable]')) return false
    if (e.key === 'F2' && row && selected.size <= 1) choose(row)
    const mod = e.metaKey || e.ctrlKey
    if (!row && !mod && !e.shiftKey && e.key === 'Enter' && selected.size === 1) {
      const item = rows().find((row) => selected.has(path(row)))
      if (item) primary(item)?.click()
    } else if (mod && e.code === 'KeyA') {
      selected = new Set(rows().map(path))
      anchor = selected.values().next().value
      sync()
    } else if (e.key === 'Escape' && selected.size) context(null)
    else if (row && e.code === 'Space' && e.target === primary(row)) choose(row, { ctrlKey: true })
    else if (linear && !mod && ['Home', 'End', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
      const items = rows()
      const i = row ? items.indexOf(row) : -1
      const next =
        e.key === 'Home'
          ? items[0]
          : e.key === 'End'
            ? items.at(-1)
            : e.key === 'ArrowDown'
              ? items[i + 1]
              : i === -1
                ? items.at(-1)
                : items[i - 1]
      move(next, e)
    } else return false
    e.preventDefault()
    e.stopPropagation()
    return true
  }
  function background(e: PointerEvent, root: Element) {
    if (e.target !== root || e.button !== 0 || !e.isPrimary) return
    const additive = e.shiftKey || e.ctrlKey || e.metaKey
    if (!additive) context(null)
    if (e.pointerType === 'touch') return
    const initial = new Set(selected)
    const box = document.createElement('div')
    box.className = 'selection-box'
    const id = e.pointerId
    const life = new AbortController()
    const signal = life.signal
    root.setPointerCapture(id)
    function end() {
      life.abort()
      box.remove()
      if (root.hasPointerCapture(id)) root.releasePointerCapture(id)
    }
    window.addEventListener(
      'pointermove',
      (ev) => {
        if (ev.pointerId !== id) return
        if (!root.isConnected) return end()
        const bounds = root.getBoundingClientRect()
        const x = Math.max(bounds.left, Math.min(bounds.right, ev.clientX))
        const y = Math.max(bounds.top, Math.min(bounds.bottom, ev.clientY))
        const left = Math.min(e.clientX, x),
          top = Math.min(e.clientY, y)
        const width = Math.abs(e.clientX - x),
          height = Math.abs(e.clientY - y)
        if (!box.isConnected) {
          if (width + height < 4) return
          document.body.append(box)
        }
        Object.assign(box.style, {
          left: left + 'px',
          top: top + 'px',
          width: width + 'px',
          height: height + 'px',
        })
        const items = rows()
        const before = selected
        selected = new Set(initial)
        for (const row of items) {
          const rect = row.getBoundingClientRect()
          if (
            rect.left < left + width &&
            rect.right > left &&
            rect.top < top + height &&
            rect.bottom > top
          )
            selected.add(path(row))
        }
        if (before.size === selected.size && [...selected].every((value) => before.has(value))) return
        anchor = selected.values().next().value
        sync(items)
      },
      { signal },
    )
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      window.addEventListener(
        type,
        (ev) => {
          if (ev.pointerId === id) end()
        },
        { signal },
      )
    }
    window.addEventListener('blur', end, { signal })
    window.addEventListener(
      'keydown',
      (ev) => {
        if (ev.key === 'Escape') end()
      },
      { signal },
    )
  }
  return { sync, reset, click, context, move, key, background, paths: () => [...selected] }
}
