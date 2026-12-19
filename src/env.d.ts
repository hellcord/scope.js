interface Window {
  scope?: import('./kernel.ts').ScopeAPI
  scopeApp?: unknown
}
declare module '*?sdk' {
  const source: string
  export default source
}

declare module 'virtual:scope-app-api' {
  interface Provider {
    expose: string[]
    modal: boolean
    load(): Promise<{
      [name: string]: unknown
      connect?(caller: {
        title: string
        signal: AbortSignal
      }): Record<string, (...args: unknown[]) => unknown>
    }>
  }
  const providers: ReadonlyMap<string, Provider>
  export default providers
}

declare module 'virtual:scope-programs' {
  type Program = Parameters<typeof import('./runtime/package-runtime.ts').systemProgram>
  const entries: ReadonlyArray<[string, Program[1], Program[2]]>
  export default entries
}
