import type * as Monaco from 'monaco-editor'

type API = typeof Monaco
type Model = Monaco.editor.ITextModel
type Position = { line: number; character: number }
type Range = { start: Position; end: Position }
type Diagnostic = { range: Range; severity?: number; message: string; source?: string }
type Hover = { contents: string | { value: string } | Array<string | { value: string }> }
type Item = {
  label: string
  insertText?: string
  detail?: string
  textEdit?: { newText: string; range?: Range }
}
// Hover responses are plain source text. A fence longer than any run in the
// response keeps even Markdown links and images inert in Monaco's renderer.
function plainHover(value: string) {
  const ticks = value.match(/`+/g) ?? []
  const fence = '`'.repeat(ticks.reduce((n, run) => Math.max(n, run.length + 1), 3))
  return fence + '\n' + value + '\n' + fence
}

type Location = { uri: string; range: Range }

const position = (p: Monaco.IPosition) => ({ line: p.lineNumber - 1, character: p.column - 1 })
const range = ({ start, end }: Range) => ({
  startLineNumber: start.line + 1,
  startColumn: start.character + 1,
  endLineNumber: end.line + 1,
  endColumn: end.character + 1,
})

// A WebSocket carries one JSON-RPC message per frame, without stdio Content-Length headers.
function transport(socket: WebSocket) {
  let sequence = 0
  const replies = new Map<number, (result?: unknown) => void>()
  function send(message: object) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ jsonrpc: '2.0', ...message }))
  }
  function request<T>(method: string, params: unknown, token?: Monaco.CancellationToken) {
    return new Promise<T | undefined>((resolve) => {
      if (token?.isCancellationRequested || socket.readyState !== WebSocket.OPEN)
        return resolve(undefined)
      const id = ++sequence
      function cancel() {
        send({ method: '$/cancelRequest', params: { id } })
        replies.get(id)?.()
      }
      const timer = setTimeout(cancel, 10000)
      const listener = token?.onCancellationRequested(cancel)
      replies.set(id, (value) => {
        replies.delete(id)
        clearTimeout(timer)
        listener?.dispose()
        resolve(value as T | undefined)
      })
      send({ id, method, params })
    })
  }
  return { send, request, replies }
}

export function createLsp(
  monaco: API,
  editor: Monaco.editor.IStandaloneCodeEditor,
  notify: (message: string) => void,
  status: (connected: boolean) => void,
) {
  let stop: (() => void) | undefined
  function disconnect() {
    stop?.()
  }
  function connect(address: string) {
    let socket: WebSocket
    try {
      const url = new URL(address)
      if (
        !['ws:', 'wss:'].includes(url.protocol) ||
        !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
        url.username ||
        url.password
      )
        throw Error()
      socket = new WebSocket(url)
    } catch {
      return notify('LSP · укажите локальный адрес, например ws://127.0.0.1:3000')
    }
    disconnect()
    const { send, request, replies } = transport(socket)
    const owner = 'lsp-' + crypto.randomUUID()
    const subscriptions: Monaco.IDisposable[] = []
    let active: Model | null = null
    let uri = ''
    let version = 0
    let initialized = false
    let incremental = false
    function closeDocument() {
      if (!active) return
      send({ method: 'textDocument/didClose', params: { textDocument: { uri } } })
      if (!active.isDisposed()) monaco.editor.setModelMarkers(active, owner, [])
      active = null
    }
    function openDocument() {
      closeDocument()
      active = editor.getModel()
      if (!active) return
      uri = active.uri.with({ authority: '' }).toString()
      send({
        method: 'textDocument/didOpen',
        params: {
          textDocument: {
            uri,
            version: ++version,
            languageId: active.getLanguageId(),
            text: active.getValue(),
          },
        },
      })
    }
    function shutdown() {
      if (stop !== shutdown) return
      stop = undefined
      status(false)
      clearTimeout(timeout)
      closeDocument()
      for (const sub of subscriptions) sub.dispose()
      for (const resolve of replies.values()) resolve()
      if (initialized && socket.readyState === WebSocket.OPEN) {
        const deadline = setTimeout(() => socket.close(), 1000)
        void request('shutdown', null).then(() => {
          clearTimeout(deadline)
          send({ method: 'exit' })
          socket.close()
        })
      } else socket.close()
    }
    stop = shutdown
    function failed() {
      if (stop !== shutdown) return
      shutdown()
      notify('LSP · соединение прервано. Проверьте адрес и сервер.')
    }
    const timeout = setTimeout(failed, 15000)
    socket.onclose = () => {
      failed()
      for (const resolve of replies.values()) resolve()
    }
    socket.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data)
        if (!message.method) return replies.get(message.id)?.(message.result)
        if (stop !== shutdown) return
        if (message.id !== undefined) {
          send({ id: message.id, error: { code: -32601, message: 'Method not supported' } })
          return
        }
        if (message.method !== 'textDocument/publishDiagnostics' || !active) return
        const params = message.params
        if (params.uri !== uri || (params.version != null && params.version !== version)) return
        const { Error, Warning, Info, Hint } = monaco.MarkerSeverity
        monaco.editor.setModelMarkers(
          active,
          owner,
          params.diagnostics.map((d: Diagnostic) => ({
            ...range(d.range),
            severity: [Error, Error, Warning, Info, Hint][d.severity ?? 1] ?? Error,
            message: d.message,
            source: d.source || 'LSP',
          })),
        )
      } catch {
        failed()
      }
    }
    socket.onopen = async () => {
      const result = await request<{
        capabilities: {
          textDocumentSync?: number | { change?: number }
          hoverProvider?: boolean
          completionProvider?: { triggerCharacters?: string[] }
          definitionProvider?: boolean
        }
      }>('initialize', {
        processId: null,
        rootUri: null,
        capabilities: {
          general: { positionEncodings: ['utf-16'] },
          textDocument: {
            hover: { contentFormat: ['plaintext'] },
            publishDiagnostics: { versionSupport: true },
          },
        },
      })
      if (stop !== shutdown) return
      if (!result?.capabilities) return failed()
      clearTimeout(timeout)
      const caps = result.capabilities
      const sync = caps.textDocumentSync
      incremental = (typeof sync === 'number' ? sync : sync?.change) === 2
      initialized = true
      send({ method: 'initialized', params: {} })
      openDocument()
      subscriptions.push(
        editor.onDidChangeModel(openDocument),
        editor.onDidChangeModelLanguage(openDocument),
        editor.onDidChangeModelContent((event) => {
          if (!active || active !== editor.getModel()) return
          const contentChanges = incremental
            ? event.changes.map((c) => ({
                range: {
                  start: position(monaco.Range.getStartPosition(c.range)),
                  end: position(monaco.Range.getEndPosition(c.range)),
                },
                text: c.text,
              }))
            : [{ text: active.getValue() }]
          send({
            method: 'textDocument/didChange',
            params: { textDocument: { uri, version: ++version }, contentChanges },
          })
        }),
      )
      // Monaco registers providers globally. Only this window's current model may use its connection.
      async function query<T>(
        method: string,
        model: Model,
        p: Monaco.Position,
        token: Monaco.CancellationToken,
      ) {
        if (model !== active) return
        const revision = version
        const value = await request<T>(
          'textDocument/' + method,
          { textDocument: { uri }, position: position(p) },
          token,
        )
        if (revision === version && active === model && !token.isCancellationRequested) return value
      }
      if (caps.hoverProvider)
        subscriptions.push(
          monaco.languages.registerHoverProvider('*', {
            async provideHover(model, p, token) {
              const hover = await query<Hover>('hover', model, p, token)
              if (!hover?.contents) return
              const parts = Array.isArray(hover.contents) ? hover.contents : [hover.contents]
              return {
                contents: parts.map((part) => ({
                  value: plainHover(typeof part === 'string' ? part : part.value),
                  isTrusted: false,
                  supportHtml: false,
                })),
              }
            },
          }),
        )
      if (caps.completionProvider)
        subscriptions.push(
          monaco.languages.registerCompletionItemProvider('*', {
            triggerCharacters: caps.completionProvider.triggerCharacters,
            async provideCompletionItems(model, p, _context, token) {
              const result = await query<Item[] | { items: Item[] }>('completion', model, p, token)
              if (!result) return
              const word = model.getWordUntilPosition(p)
              const fallback = new monaco.Range(p.lineNumber, word.startColumn, p.lineNumber, p.column)
              return {
                suggestions: (Array.isArray(result) ? result : result.items).map((item) => ({
                  label: item.label,
                  detail: item.detail,
                  kind: monaco.languages.CompletionItemKind.Text,
                  insertText: item.textEdit?.newText ?? item.insertText ?? item.label,
                  range: item.textEdit?.range ? range(item.textEdit.range) : fallback,
                })),
              }
            },
          }),
        )
      if (caps.definitionProvider)
        subscriptions.push(
          monaco.languages.registerDefinitionProvider('*', {
            async provideDefinition(model, p, token) {
              const result = await query<Location | Location[]>('definition', model, p, token)
              if (!result) return
              return (Array.isArray(result) ? result : [result])
                .filter((loc) => loc.uri === uri)
                .map((loc) => ({ uri: model.uri, range: range(loc.range) }))
            },
          }),
        )
      status(true)
      notify('LSP · подключено')
    }
  }
  const disposed = editor.onDidDispose(disconnect)
  return {
    connect,
    disconnect,
    get connected() {
      return !!stop
    },
    dispose() {
      disposed.dispose()
      disconnect()
    },
  }
}
