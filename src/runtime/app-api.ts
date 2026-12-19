import providers from 'virtual:scope-app-api'

// The import map contains only stubs. The receiving end checks every call again.
export const appImports = Object.create(null) as Record<string, string>
for (const [name, { expose }] of providers) {
  const code = expose
    .map(
      (method, i) =>
        `const fn${i}=(...args)=>scopeApp.invokeApp(${JSON.stringify(name)},${JSON.stringify(method)},args);export {fn${i} as ${method}}`,
    )
    .join('\n')
  appImports[name] = 'data:text/javascript;charset=utf-8,' + encodeURIComponent(code)
}

export function appClient(title: string, signal: AbortSignal, focused: () => boolean) {
  let pendingModal = false
  return async (name: unknown, method: unknown, args: unknown) => {
    const provider = typeof name === 'string' ? providers.get(name) : undefined
    if (
      !provider ||
      typeof method !== 'string' ||
      !provider.expose.includes(method) ||
      !Array.isArray(args)
    )
      throw Error('Метод приложения недоступен')
    signal.throwIfAborted()
    if (provider.modal) {
      if (pendingModal || !focused() || document.querySelector('dialog[open]')) return null
      pendingModal = true
    }
    try {
      const module = await provider.load()
      signal.throwIfAborted()
      if (provider.modal && (!focused() || document.querySelector('dialog[open]'))) return null
      const api = module.connect ? module.connect({ title, signal }) : module
      const handler = api[method]
      if (!Object.hasOwn(api, method) || typeof handler !== 'function')
        throw Error('Метод приложения недоступен')
      return await handler(...args)
    } finally {
      if (provider.modal) pendingModal = false
    }
  }
}
