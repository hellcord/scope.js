import { init, parse } from 'es-module-lexer'

// Blob and data URLs cannot resolve relative imports. Rewrite literal module
// specifiers to stable virtual URLs and let the native module loader link them.
export function moduleGraph(
  origin: string,
  read: (url: URL) => string | Promise<string>,
  extensions?: () => Promise<typeof import('./package-jsx.ts')>,
) {
  const imports: Record<string, string> = Object.create(null)
  async function compile(source: string, from: URL) {
    if (extensions && /\.(jsx|tsx?|css)$/.test(from.pathname)) {
      const { transformModule } = await extensions()
      source = await transformModule(source, from)
    }
    await init()
    const [refs] = parse(source)
    for (const { specifier: n, start: s, end: e, type } of [...refs].reverse()) {
      if (extensions && n && (n.startsWith('app:') || n.startsWith('std:') || n.startsWith('@scope/'))) {
        if ((n === 'std:ui' || n === '@scope/ui') && !imports[n])
          await (await extensions()).linkUI(imports)
        if (!imports[n]) throw Error('Модуль недоступен в этом контексте · ' + n)
        continue
      }
      if (extensions && (n === 'preact' || n?.startsWith('preact/'))) {
        if (!imports.preact) (await extensions()).linkPreact(imports)
        if (!imports[n]) throw Error('Модуль недоступен · ' + n)
        continue
      }
      if (!n || !/^\.?\.?\//.test(n)) continue
      const target = new URL(n, from)
      const id = target.href
      if (target.origin === origin && !(id in imports)) {
        imports[id] = ''
        const code = await compile(await read(target), target)
        imports[id] = 'data:text/javascript;charset=utf-8,' + encodeURIComponent(code)
      }
      source = source.slice(0, s) + (type === 'dynamic' ? JSON.stringify(id) : id) + source.slice(e)
    }
    return source + '\n//# sourceURL=' + from.href
  }
  return { imports, compile }
}
