import ui from '../sdk/ui.tsx?raw'
// These are ESM sources, not host objects. Each opaque frame gets its own
// Preact instance, shared by its JSX runtime, hooks and application modules.
declare const __PREACT_MODULES__: Record<string, string>
const libraries = __PREACT_MODULES__
export function linkPreact(imports: Record<string, string>) {
  for (const [name, code] of Object.entries(libraries))
    imports[name] = 'data:text/javascript;charset=utf-8,' + encodeURIComponent(code)
}

export async function linkUI(imports: Record<string, string>) {
  if (!imports.preact) linkPreact(imports)
  const code = await transformModule(ui, { pathname: '/@scope/ui.tsx' })
  imports['std:ui'] = imports['@scope/ui'] =
    'data:text/javascript;charset=utf-8,' + encodeURIComponent(code)
}

export async function transformModule(source: string, url: Pick<URL, 'pathname'>) {
  const path = decodeURIComponent(url.pathname.slice(1))
  if (path.endsWith('.css'))
    return `const style = document.createElement('style')
style.textContent = ${JSON.stringify(source)}
document.head.append(style)`
  const jsx = /\.[jt]sx$/.test(path)
  const typescript = /\.tsx?$/.test(path)
  if (!jsx && !typescript) return source
  const { transform } = await import('sucrase')
  return transform(source, {
    filePath: path,
    transforms: typescript ? (jsx ? ['typescript', 'jsx'] : ['typescript']) : ['jsx'],
    jsxRuntime: 'automatic',
    jsxImportSource: 'preact',
    production: true,
    disableESTransforms: true,
  }).code
}
