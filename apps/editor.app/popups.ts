import { editor } from 'monaco-editor'

// Monaco chooses above/below using the browser viewport, even with allowOverflow
// disabled. Keep its anchor and flip only when the widget crosses our window.
export function containPopups(view: editor.IStandaloneCodeEditor) {
  let layer: HTMLElement | null = null
  const observer = new MutationObserver((changes) => {
    if (changes.some(({ target }) => target.parentNode === layer)) place()
  })
  function place() {
    if (!layer) return
    const { width, height } = view.getLayoutInfo()
    const line = view.getOption(editor.EditorOption.lineHeight)
    for (const widget of layer.querySelectorAll<HTMLElement>(
      ':scope > [monaco-visible-content-widget]',
    )) {
      const { offsetLeft: left, offsetTop: top, offsetWidth: w, offsetHeight: h } = widget
      const x = Math.max(2, Math.min(left, width - w - 2))
      const opposite = top < 0 ? top + h + line + 4 : top + h > height ? top - h - line - 4 : top
      const y = Math.max(2, Math.min(opposite, height - h - 2))
      const shift = x === left && y === top ? '' : x - left + 'px ' + (y - top) + 'px'
      if (widget.style.translate !== shift) widget.style.translate = shift
    }
  }
  function attach() {
    observer.disconnect()
    layer = view.getDomNode()?.querySelector<HTMLElement>('.overflowingContentWidgets') ?? null
    if (!layer) return
    observer.observe(layer, {
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'monaco-visible-content-widget'],
    })
    place()
  }
  const model = view.onDidChangeModel(attach)
  const layout = view.onDidLayoutChange(place)
  view.onDidDispose(() => {
    observer.disconnect()
    model.dispose()
    layout.dispose()
  })
}
