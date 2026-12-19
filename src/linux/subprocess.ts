import type { Subprocess } from 'unkernel/web'
import type { LinuxResult } from '../sdk/linux.ts'

// One private channel per spawn. The guest process only sees ordinary pipes.
export async function connectProcess(child: Subprocess, port: MessagePort): Promise<LinuxResult> {
  const input = child.stdin.getWriter()
  const limit = 1024 * 1024
  let ended = false
  let inputBytes = 0
  port.onmessage = ({ data }) => {
    if (data?.kill === 'SIGTERM' || data?.kill === 'SIGKILL') {
      child.kill(data.kill)
      return
    }
    if (ended) return
    if (data?.end) {
      ended = true
      void input.close().catch(() => {})
    } else if (typeof data?.write === 'string') {
      const size = new TextEncoder().encode(data.write).length
      inputBytes += size
      if (inputBytes > limit) {
        ended = true
        child.kill('SIGKILL')
        return
      }
      void input
        .write(data.write)
        .catch(() => {
          ended = true
        })
        .finally(() => {
          inputBytes -= size
        })
    }
  }
  async function pump(name: 'stdout' | 'stderr') {
    const decoder = new TextDecoder()
    let bytes = 0
    const send = (text: string) => {
      if (text) port.postMessage({ stream: name, text })
    }
    await child[name].pipeTo(
      new WritableStream<Uint8Array>({
        write(chunk) {
          bytes += chunk.length
          if (bytes > limit) throw Error('Превышен лимит вывода ' + name)
          send(decoder.decode(chunk, { stream: true }))
        },
        close: () => send(decoder.decode()),
      }),
    )
  }
  try {
    port.postMessage({ pid: child.pid })
    const [exit] = await Promise.all([child.ended, pump('stdout'), pump('stderr')])
    if (exit.type !== 'exit' && exit.type !== 'signal') throw Error('Процесс недоступен')
    return {
      stdout: '',
      stderr: '',
      exitCode: exit.type === 'exit' ? exit.code : null,
      signal: exit.type === 'signal' ? exit.signal : null,
    }
  } finally {
    port.onmessage = null
    input.releaseLock()
    await child.close().catch(() => {})
  }
}
