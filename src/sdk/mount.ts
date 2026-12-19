import { h, render, type ComponentType } from 'preact'

// The same owner mounts trusted views and isolated JSX entry points.
export function mountWindow<Props extends object>(
  Component: ComponentType<Props & { signal: AbortSignal }>,
  root: HTMLElement,
  props: Props,
) {
  const life = new AbortController()
  render(h(Component, { ...props, signal: life.signal }), root)
  return () => {
    if (life.signal.aborted) return
    life.abort()
    render(null, root)
  }
}
