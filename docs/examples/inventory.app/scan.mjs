import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

const entries = []
for (const dir of process.argv.slice(2)) {
  for (const name of (await readdir(dir, { withFileTypes: true }))
    .filter((d) => d.isDirectory() && d.name.endsWith('.app'))
    .map((d) => d.name)
    .sort()) {
    const path = join(dir, name)
    try {
      const data = JSON.parse(await readFile(join(path, 'manifest.json'), 'utf8'))
      entries.push({
        dir,
        path,
        title: typeof data.title === 'string' ? data.title : name,
        commands: Object.keys(data.commands ?? {}),
        text: JSON.stringify(data, null, 2),
      })
    } catch {
      entries.push({ dir, path, title: name, commands: [], text: 'Не удалось прочитать manifest.json' })
    }
  }
}
console.log(JSON.stringify(entries))
