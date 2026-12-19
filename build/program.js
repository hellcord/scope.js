import ts from 'typescript'
import { catalog } from '../src/runtime/catalog.ts'

// ESM caches a module after its first evaluation. Keep ordinary imports shared,
// but run the entry body with fresh SDK bindings on every launch.
export function compileProgram(source, id) {
  const file = ts.createSourceFile(id, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const imports = []
  const bindings = []
  const body = []
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement)) {
      if (
        ts.isExportDeclaration(statement) ||
        ts.isExportAssignment(statement) ||
        statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
      )
        throw Error('Главный модуль приложения не должен экспортировать значения · ' + id)
      body.push(statement.getFullText(file))
      continue
    }
    const spec = statement.moduleSpecifier.text
    if (spec !== 'std:main' && spec !== 'std:process' && spec !== 'std:fs') {
      imports.push(statement.getFullText(file))
      continue
    }
    const clause = statement.importClause
    if (clause?.isTypeOnly) continue
    if (clause?.name || !clause?.namedBindings || !ts.isNamedImports(clause.namedBindings))
      throw Error('Используйте именованные импорты из ' + spec + ' · ' + id)
    for (const item of clause.namedBindings.elements) {
      if (item.isTypeOnly) continue
      if (spec === 'std:fs') {
        const name = (item.propertyName ?? item.name).text
        if (
          ![
            'readFile',
            'readText',
            'readJSON',
            'writeFile',
            'writeJSON',
            'appendFile',
            'readdir',
            'exists',
            'stat',
            'mkdir',
            'rm',
            'rename',
            'copyFile',
          ].includes(name)
        )
          throw Error('Неизвестный импорт из std:fs · ' + id)
        bindings.push('fs: { ' + name + ': ' + item.name.text + ' }')
        continue
      }
      if (spec === 'std:process') {
        const name = (item.propertyName ?? item.name).text
        if (
          !['exec', 'spawn', 'pwd', 'cd', 'list', 'kill', 'which', 'memory', 'isExecError'].includes(
            name,
          )
        )
          throw Error('Неизвестный импорт из std:process · ' + id)
        bindings.push('linux: { ' + name + ': ' + item.name.text + ' }')
        continue
      }
      bindings.push(
        item.propertyName ? item.propertyName.getText(file) + ': ' + item.name.text : item.name.text,
      )
    }
  }
  return (
    imports.join('\n') +
    '\nexport default async function({ ' +
    bindings.join(', ') +
    ' }) {\n' +
    body.join('\n') +
    '\n}'
  )
}

// The system catalog is the only allowlist. Exclude shell services, user
// volumes and isolated renderers from the host's static import graph.
export function systemEntries(specs) {
  const imports = []
  const entries = []
  for (const { id, main, shell, isolated } of specs) {
    if (shell) continue
    if (!/^[a-z][a-z0-9_]*$/.test(id) || main !== 'main.ts')
      throw Error('Проверьте точку входа системного приложения · ' + id)
    const dir = '/apps/' + id + '.app/'
    imports.push('import main_' + id + ' from ' + JSON.stringify(dir + main + '?program'))
    if (!isolated) imports.push('import view_' + id + ' from ' + JSON.stringify(dir + 'renderer.tsx'))
    entries.push(
      '[' + JSON.stringify(id) + ',main_' + id + ',' + (isolated ? 'null' : 'view_' + id) + ']',
    )
  }
  return imports.join('\n') + '\nexport default [' + entries.join(',') + ']'
}

export default function program() {
  return {
    name: 'scope-program',
    enforce: 'pre',
    resolveId(id) {
      if (id === 'virtual:scope-programs') return '\0scope-programs'
    },
    load(id) {
      if (id === '\0scope-programs') return systemEntries(Object.values(catalog))
    },
    transform(source, id) {
      if (id.endsWith('/main.ts?program')) return compileProgram(source, id)
    },
  }
}
