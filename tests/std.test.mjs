import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import test from 'node:test'
import ts from 'typescript'
import { providers } from '../build/app-api.js'
import { moduleGraph } from '../src/runtime/modules.ts'

test('apps · every application imports local files or packages only', () => {
  const registry = providers(resolve('apps'))
  for (const app of readdirSync('apps').filter((name) => name.endsWith('.app'))) {
    const root = resolve('apps', app)
    for (const file of readdirSync(root, { recursive: true }).filter((name) =>
      /\.[cm]?[jt]sx?$/.test(name),
    )) {
      const path = resolve(root, file)
      const source = ts.createSourceFile(file, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest)
      function visit(node) {
        const spec =
          ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
            ? node.moduleSpecifier
            : ts.isImportTypeNode(node)
              ? node.argument.literal
              : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
                ? node.arguments[0]
                : null
        if (spec && ts.isStringLiteralLike(spec)) {
          const id = spec.text
          const message = app + '/' + file + ' → ' + id
          assert.doesNotMatch(id, /^(?:@scope\/|src\/|\/|file:)/, message)
          if (id.startsWith('std:')) assert.match(id, /^std:[a-z]+$/, message)
          if (id.startsWith('app:')) {
            assert.notEqual(id, 'app:' + app.slice(0, -4), message)
            assert.ok(registry.has(id), message)
          }
          if (id.startsWith('.')) {
            const target = relative(root, resolve(dirname(path), id))
            assert.ok(!target.startsWith('..') && !isAbsolute(target), message)
          }
        }
        ts.forEachChild(node, visit)
      }
      visit(source)
    }
  }
})

test('sandbox · host modules cannot be linked into application frames', async () => {
  const base = new URL('https://app.invalid/main.js')
  const graph = moduleGraph(base.origin, assert.fail, assert.fail)
  for (const id of ['std:windows', 'std:disk', 'std:linux', 'std:main', '@scope/main', 'app:unknown']) {
    await assert.rejects(graph.compile("import '" + id + "'", base), /Модуль недоступен/)
  }
})

test('app:* · public methods exist on their system providers', async () => {
  const registry = providers(resolve('apps'))
  assert.ok(registry.has('app:files'))
  assert.ok(registry.has('app:dialogs'))
  const config = ts.readConfigFile('tsconfig.json', ts.sys.readFile)
  const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd())
  const program = ts.createProgram(
    [...registry.values()].map(({ file }) => file),
    options,
  )
  const checker = program.getTypeChecker()
  for (const [id, { file, expose }] of registry) {
    const source = program.getSourceFile(file)
    const api = checker.getTypeOfSymbolAtLocation(checker.getSymbolAtLocation(source), source)
    const remote = api.getProperty('connect')?.valueDeclaration
    const methods = remote
      ? checker.getTypeAtLocation(remote).getCallSignatures()[0].getReturnType()
      : api
    for (const name of expose) {
      for (const shape of [api, methods]) {
        const method = shape.getProperty(name)
        assert.ok(
          method && checker.getTypeOfSymbolAtLocation(method, source).getCallSignatures().length,
          id + '.' + name,
        )
      }
    }
  }
})

test('std:* · no direct imports or re-exports from application packages', () => {
  for (const file of readdirSync('src/std').filter((name) => name.endsWith('.ts'))) {
    const source = readFileSync(resolve('src/std', file), 'utf8')
    for (const { fileName } of ts.preProcessFile(source, true, true).importedFiles)
      assert.doesNotMatch(fileName, /^(app:|(?:\.\.\/)+apps\/)/, file + ' → ' + fileName)
  }
})

test('ESM · static imports across apps and system modules are acyclic', () => {
  const { options, fileNames } = ts.getParsedCommandLineOfConfigFile('tsconfig.json', {}, ts.sys)
  const graph = new Map()
  for (const file of fileNames) {
    if (file.endsWith('.d.ts')) continue
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest)
    const deps = []
    for (const node of source.statements) {
      if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue
      const clause = node.importClause ?? node
      const bindings = clause.namedBindings ?? clause.exportClause
      if (
        clause.isTypeOnly ||
        (!clause.name &&
          bindings?.elements?.length &&
          bindings.elements.every((item) => item.isTypeOnly))
      )
        continue
      const id = node.moduleSpecifier?.text
      if (!id) continue
      const target = ts.resolveModuleName(id, file, options, ts.sys).resolvedModule
      if (target && !target.isExternalLibraryImport) deps.push(resolve(target.resolvedFileName))
    }
    graph.set(resolve(file), deps)
  }
  const done = new Set()
  const stack = []
  function visit(file) {
    if (done.has(file) || !graph.has(file)) return
    const i = stack.indexOf(file)
    if (i >= 0) assert.fail([...stack.slice(i), file].map((name) => relative('.', name)).join(' → '))
    stack.push(file)
    for (const dependency of graph.get(file)) visit(dependency)
    stack.pop()
    done.add(file)
  }
  assert.ok(graph.get(resolve('apps/dock.app/api.ts')).includes(resolve('apps/settings.app/api.ts')))
  for (const file of graph.keys()) visit(file)
})
