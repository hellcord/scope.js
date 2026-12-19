import { createHash } from 'node:crypto'
import { createInterface } from 'node:readline'

for await (const line of createInterface({ input: process.stdin })) {
  const { text } = JSON.parse(line)
  const hash = createHash('sha256').update(text).digest('hex')
  console.log(JSON.stringify({ hash, pid: process.pid }))
}
