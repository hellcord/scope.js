import { useState } from 'preact/hooks'
import { spawn, type ChildProcess } from 'std:process'
import { Stack, Button, Field } from 'std:ui'

export default function Digest() {
  const [text, setText] = useState('Привет')
  const [child, setChild] = useState<ChildProcess>()
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('Первый расчёт запустит Node.js.')
  const [hash, setHash] = useState('')

  async function start() {
    const worker = await spawn('node', ['--', 'worker.mjs'], { cwd: '.' })
    setChild(worker)
    // A chunk can contain part of a line or several lines.
    let pending = ''
    worker.stdout.on('data', (chunk) => {
      const lines = (pending + chunk).split('\n')
      pending = lines.pop()!
      for (const line of lines) {
        const result = JSON.parse(line)
        setHash(result.hash)
        setStatus('Node.js · PID ' + result.pid)
        setBusy(false)
      }
    })
    let error = ''
    worker.stderr.on('data', (chunk) => {
      error += chunk
    })
    void worker.exited.then((exit) => {
      setChild(undefined)
      setBusy(false)
      setStatus(exit.error || error || 'Процесс завершён')
    })
    return worker
  }

  async function calculate() {
    setBusy(true)
    setHash('')
    setStatus(child ? 'Вычисление…' : 'Запуск Node.js…')
    try {
      const worker = child ?? (await start())
      worker.stdin.write(JSON.stringify({ text }) + '\n')
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error))
      setBusy(false)
    }
  }

  return (
    <Stack style={{ padding: 18 }}>
      <Field
        label="Текст"
        value={text}
        disabled={busy}
        onValueChange={(value) => {
          setText(value)
          setHash('')
        }}
      />
      <Stack direction="row">
        <Button variant="primary" disabled={busy} onClick={calculate}>
          Вычислить SHA-256
        </Button>
        <Button
          disabled={!child || busy}
          onClick={() => {
            setBusy(true)
            child?.stdin.end()
          }}
        >
          Завершить
        </Button>
      </Stack>
      <output style={{ overflowWrap: 'anywhere', fontFamily: 'monospace' }}>{hash}</output>
      <div role="status">{status}</div>
    </Stack>
  )
}
