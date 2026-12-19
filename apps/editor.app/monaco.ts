import { containPopups } from './popups.ts'
import * as monaco from 'monaco-editor'
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker'
import TSWorker from 'monaco-editor/language/typescript/ts.worker.js?worker'
import JSONWorker from 'monaco-editor/language/json/json.worker.js?worker'
import CSSWorker from 'monaco-editor/language/css/css.worker.js?worker'
import HTMLWorker from 'monaco-editor/language/html/html.worker.js?worker'
import { read, save } from 'std:storage'
import { ask } from 'app:dialogs'
import { notify } from 'app:panel'
import { createLsp } from './lsp.ts'
import { paths, typings } from 'std:typings'
import { absolute } from './documents.ts'

const { editor, typescript: ts } = monaco
self.MonacoEnvironment = {
  getWorker(_, label) {
    switch (label) {
      case 'typescript':
      case 'javascript':
        return new TSWorker()
      case 'json':
        return new JSONWorker()
      case 'css':
      case 'less':
      case 'scss':
        return new CSSWorker()
      case 'html':
      case 'handlebars':
      case 'razor':
        return new HTMLWorker()
      default:
        return new EditorWorker()
    }
  },
}
for (const defaults of [ts.typescriptDefaults, ts.javascriptDefaults]) {
  defaults.setCompilerOptions({
    ...defaults.getCompilerOptions(),
    baseUrl: '/',
    paths,
    skipLibCheck: true,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.NodeJs,
    jsx: ts.JsxEmit.Preserve,
    allowJs: true,
    allowNonTsExtensions: true,
    allowImportingTsExtensions: true,
    noEmit: true,
  })
  defaults.setExtraLibs(typings)
  defaults.setEagerModelSync(true)
}
for (const defaults of [monaco.json.jsonDefaults, monaco.css.cssDefaults, monaco.html.htmlDefaults]) {
  defaults.setModeConfiguration({ ...defaults.modeConfiguration, documentFormattingEdits: false })
}
const parsers: Record<string, string> = {
  javascript: 'babel',
  typescript: 'typescript',
  html: 'html',
  css: 'css',
  json: 'json',
}
for (const [language, parser] of Object.entries(parsers)) {
  monaco.languages.registerDocumentFormattingEditProvider(language, {
    displayName: 'Prettier',
    async provideDocumentFormattingEdits(model, options, token) {
      const version = model.getVersionId()
      try {
        const { pretty } = await import('./format.ts')
        if (token.isCancellationRequested || model.isDisposed()) return []
        const value = model.getValue()
        const text = await pretty(value, parser, options.tabSize, !options.insertSpaces)
        if (
          token.isCancellationRequested ||
          model.isDisposed() ||
          model.getVersionId() !== version ||
          value === text
        )
          return []
        return [{ range: model.getFullModelRange(), text }]
      } catch (e) {
        if (!token.isCancellationRequested) notify('Prettier · ' + String(e).split('\n')[0])
        return []
      }
    },
  })
}

export type SavedView = { state: monaco.editor.ICodeEditorViewState | null; original?: string }
type RecordState = SavedView & { model: monaco.editor.ITextModel }
export function createCode(
  host: HTMLElement,
  key: string,
  signal: AbortSignal,
  change: (text: string) => void,
  position: (line: number, column: number) => void,
  open: (path: string) => void,
  status: (connected: boolean) => void,
  problems: (count: number) => void,
) {
  const models = new Map<string, RecordState>()
  const view = editor.create(host, {
    model: null,
    automaticLayout: true,
    editContext: false,
    minimap: { enabled: false },
    wordWrap: 'on',
    scrollBeyondLastLine: false,
    lineNumbersMinChars: 3,
    padding: { top: 12, bottom: 12 },
    fontFamily: '"JetBrains Mono", monospace',
    stickyScroll: { enabled: false },
    scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
    renderWhitespace: 'selection',
    formatOnPaste: true,
    formatOnType: true,
    links: false,
    unicodeHighlight: { ambiguousCharacters: false, nonBasicASCII: false },
  })
  function settings() {
    const css = getComputedStyle(document.documentElement)
    const light = document.documentElement.classList.contains('light')
    const color = (key: string) => {
      const value = css.getPropertyValue('--' + key).trim()
      // Monaco token themes require six-digit hex, even for CSS shorthand.
      return value.length === 4 ? '#' + [...value.slice(1)].map((c) => c + c).join('') : value
    }
    const size = parseInt(color('size')) || 15
    editor.defineTheme('scope', {
      base: light ? 'vs' : 'vs-dark',
      inherit: true,
      colors: {
        'editor.background': color('bg'),
        'editor.foreground': color('ink'),
        'editorLineNumber.foreground': color('muted'),
        'editorCursor.foreground': color('purple'),
      },
      rules: Object.entries({
        keyword: 'purple',
        string: 'green',
        number: 'orange',
        comment: 'muted',
        tag: 'blue',
        identifier: 'ink',
        type: 'cyan',
      }).map(([token, name]) => ({ token, foreground: color(name).slice(1) })),
    })
    editor.setTheme('scope')
    view.updateOptions({ fontSize: size, lineHeight: Math.round(size * 1.5) })
  }
  settings()
  containPopups(view)
  const lsp = createLsp(monaco, view, notify, status)
  const opener = editor.registerEditorOpener({
    openCodeEditor(source, uri, target) {
      if (source !== view) return false
      for (const [path, { model }] of models) {
        if (model.uri.toString() !== uri.toString()) continue
        open(path)
        if (target) {
          const pos = 'lineNumber' in target ? target : monaco.Range.getStartPosition(target)
          view.setPosition(pos)
          view.revealPositionInCenterIfOutsideViewport(pos)
        }
        return true
      }
      return false
    },
  })
  function updateProblems() {
    const model = view.getModel()
    const markers = model ? editor.getModelMarkers({ resource: model.uri }) : []
    problems(markers.filter((m) => m.severity >= monaco.MarkerSeverity.Warning).length)
  }
  const markers = editor.onDidChangeMarkers((resources) => {
    if (resources.some((uri) => uri.toString() === view.getModel()?.uri.toString())) updateProblems()
  })
  view.onDidChangeModel(updateProblems)

  const connect = async () => {
    const url = await ask('LSP · Адрес локального сервера', 'ws://127.0.0.1:3000', {
      accept: 'Подключить',
      signal,
      message: 'Сервер получит путь и содержимое каждого активного файла в этом окне до отключения.',
    })
    if (url && !signal.aborted) lsp.connect(url)
  }
  view.addAction({ id: 'scope.lsp.connect', label: 'LSP: Подключиться', run: connect })
  view.addAction({ id: 'scope.lsp.disconnect', label: 'LSP: Отключиться', run: () => lsp.disconnect() })
  view.addAction({
    id: 'scope.commands',
    label: 'Палитра команд',
    keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyP],
    run: () => view.getAction('editor.action.quickCommand')?.run(),
  })
  const formatEnabled = () => read('editor.formatOnSave', false)
  const toggleFormat = () => {
    const enabled = !formatEnabled()
    save('editor.formatOnSave', enabled)
    notify('Форматирование при сохранении ' + (enabled ? 'включено' : 'выключено'))
  }
  view.addAction({
    id: 'scope.formatOnSave',
    label: 'Форматировать при сохранении: переключить',
    run: toggleFormat,
  })
  const format = async () => {
    const model = view.getModel()
    if (
      !model ||
      view.getOption(editor.EditorOption.readOnly) ||
      !Object.hasOwn(parsers, model.getLanguageId())
    )
      return
    await view.getAction('editor.action.formatDocument')?.run()
  }
  let current = ''
  let syncing = false
  view.onDidChangeModelContent(() => {
    if (!syncing && current) change(view.getValue())
  })
  view.onDidChangeCursorPosition((e) => position(e.position.lineNumber, e.position.column))
  function snapshot(path: string) {
    const record = models.get(path)
    if (!record) return
    return { state: current === path ? view.saveViewState() : record.state, original: record.original }
  }
  function show(path: string, value: string, readOnly: boolean, saved?: SavedView) {
    if (current && current !== path) {
      const previous = models.get(current)
      if (previous) previous.state = view.saveViewState()
    }
    current = path
    if (!path) {
      view.setModel(null)
      return
    }
    let record = models.get(path)
    if (!record) {
      const uri = monaco.Uri.from({
        scheme: 'file',
        authority: key.replaceAll(':', '-'),
        path: path.startsWith('./') ? '/untitled/' + path.slice(2) : absolute(path),
      })
      const model = editor.createModel(saved?.original ?? value, undefined, uri)
      model.updateOptions({ tabSize: 2, insertSpaces: true })
      if (model.getValue() !== value) {
        model.pushEditOperations([], [{ range: model.getFullModelRange(), text: value }], () => null)
        model.pushStackElement()
      }
      record = { model, state: saved?.state ?? null, original: saved?.original ?? value }
      models.set(path, record)
    }
    if (view.getModel() !== record.model) {
      view.setModel(record.model)
      if (record.state) view.restoreViewState(record.state)
    }
    view.updateOptions({ readOnly, ariaLabel: 'Редактор · ' + path.replace(/^\.\//, '') })
    const pos = view.getPosition()
    if (pos) position(pos.lineNumber, pos.column)
  }
  function update(path: string, text: string) {
    const record = models.get(path)
    if (!record || record.model.getValue() === text) return
    const state = current === path ? view.saveViewState() : null
    syncing = true
    try {
      record.model.setValue(text)
      record.original = text
      if (state) view.restoreViewState(state)
    } finally {
      syncing = false
    }
  }
  return {
    settings,
    show,
    update,
    snapshot,
    prune(visible: Set<string>) {
      for (const [path, { model }] of models)
        if (!visible.has(path)) {
          model.dispose()
          models.delete(path)
        }
    },
    nextProblem: () => view.getAction('editor.action.marker.nextInFiles')?.run(),
    language() {
      const id = view.getModel()?.getLanguageId()
      if (!id || id === 'plaintext') return 'Текст'
      return monaco.languages.getLanguages().find((lang) => lang.id === id)?.aliases?.[0] || id
    },
    focus: () => view.focus(),
    resize: () => view.layout(),
    select(start: number, end: number) {
      const model = view.getModel()
      if (!model || start < 0 || end > model.getValueLength()) return
      const range = monaco.Range.fromPositions(model.getPositionAt(start), model.getPositionAt(end))
      view.setSelection(range)
      view.revealRangeInCenterIfOutsideViewport(range)
      view.focus()
    },
    commands: {
      palette: () => view.getAction('editor.action.quickCommand')?.run(),
      format,
      formatEnabled,
      toggleFormat,
      connectLsp: connect,
      disconnectLsp: () => lsp.disconnect(),
      hasLsp() {
        return lsp.connected
      },
    },
    destroy() {
      markers.dispose()
      opener.dispose()
      lsp.dispose()
      view.dispose()
      for (const { model } of models.values()) model.dispose()
      models.clear()
    },
  }
}
