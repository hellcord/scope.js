import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve, relative } from 'node:path'
import test from 'node:test'
import ts from 'typescript'
import { declarations } from '../build/sdk-types.js'

function project(file) {
  const { options, fileNames } = ts.getParsedCommandLineOfConfigFile(file, {}, ts.sys)
  return ts.createProgram(fileNames, options)
}

test('SDK · isolated examples see no host modules', () => {
  const sdk = project('tsconfig.sdk.json')
  for (const { fileName } of sdk.getSourceFiles()) {
    const path = relative(process.cwd(), fileName)
    assert.doesNotMatch(path, /^(apps\/|src\/(?!sdk\/))/)
  }
  const diagnostics = ts.getPreEmitDiagnostics(sdk)
  assert.equal(diagnostics.length, 0, ts.formatDiagnostics(diagnostics, ts.createCompilerHost({})))
})

test('SDK · declarations match the public bridge and manifests', async () => {
  const root = resolve('src/sdk/public/apps')
  const files = await declarations()
  assert.deepEqual(readdirSync(root).sort(), [...files.keys()].sort())
  for (const [name, text] of files)
    assert.equal(
      readFileSync(resolve(root, name), 'utf8'),
      text,
      'Обновите SDK через npm run sdk:types · ' + name,
    )
})
