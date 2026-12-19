export const esc = (value: unknown) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  )
export function $<K extends keyof HTMLElementTagNameMap>(
  selector: K,
  root?: ParentNode,
): HTMLElementTagNameMap[K]
export function $<E extends Element = HTMLElement>(selector: string, root?: ParentNode): E
export function $(selector: string, root: ParentNode = document) {
  return root.querySelector(selector)
}
export const action = (root: ParentNode, id: string) =>
  $<HTMLButtonElement>(`[data-action="${id}"]`, root)
export function bind(
  root: HTMLElement,
  handlers: Record<string, (button: HTMLButtonElement, event: MouseEvent) => void>,
) {
  root.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return
    const button = event.target.closest<HTMLButtonElement>('button[data-action]')
    const action = button?.dataset.action
    if (button && action && Object.hasOwn(handlers, action)) handlers[action](button, event)
  })
}
