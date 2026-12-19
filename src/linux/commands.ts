import type { HostCommand, KernelHandle } from 'unkernel/web'

type Machine = Pick<KernelHandle, 'exec' | 'commands' | 'addCommand' | 'removeCommand'>

async function add(vm: Machine, name: string, handler: HostCommand) {
  const check = await vm.exec('bash', ['--norc', '-c', 'type -t -- "$1"', 'scope', name])
  if (check.exitCode !== 1 || vm.commands.has(name))
    throw Error('Команда Linux уже существует · ' + name)
  await vm.addCommand(name, handler)
}

// Keep registrations across VM restarts. Serialize attachment with package updates
// so a command installed during boot cannot be lost or registered twice.
export class CommandRegistry {
  private machine: Machine | null = null
  private handlers = new Map<string, { id: string; handler: HostCommand }>()
  private attached = new Set<string>()
  private pending = Promise.resolve()
  private report: (message: string) => void

  constructor(report: (message: string) => void) {
    this.report = report
  }

  private schedule(task: () => Promise<void>) {
    const operation = this.pending.then(task)
    this.pending = operation.catch(() => {})
    return operation
  }

  connect(vm: Machine | null) {
    return this.schedule(async () => {
      if (this.machine === vm) return
      this.machine = vm
      this.attached.clear()
      if (!vm) return
      for (const [name, { handler }] of this.handlers) {
        try {
          await add(vm, name, handler)
          this.attached.add(name)
        } catch (error) {
          this.report(error instanceof Error ? error.message : String(error))
        }
      }
    })
  }

  replace(id: string, next: ReadonlyMap<string, HostCommand>, persist: () => Promise<void>) {
    return this.schedule(async () => {
      for (const name of next.keys()) {
        const owner = this.handlers.get(name)
        if (owner && owner.id !== id) throw Error('Команда уже занята · ' + name)
      }
      const previous = new Map([...this.handlers].filter(([, owner]) => owner.id === id))
      const vm = this.machine
      const undo: Array<() => Promise<unknown>> = []
      try {
        if (vm) {
          for (const [name, handler] of next) {
            const old = previous.get(name)
            if (old && this.attached.has(name)) {
              await vm.addCommand(name, handler)
              undo.push(async () => vm.addCommand(name, old.handler))
            } else {
              await add(vm, name, handler)
              undo.push(async () => vm.removeCommand(name))
            }
          }
          for (const [name, { handler }] of previous) {
            if (next.has(name) || !this.attached.has(name)) continue
            await vm.removeCommand(name)
            undo.push(async () => vm.addCommand(name, handler))
          }
        }
        await persist()
      } catch (error) {
        for (const restore of undo.reverse())
          await restore().catch((e) => this.report(e instanceof Error ? e.message : String(e)))
        throw error
      }
      for (const name of previous.keys()) {
        this.handlers.delete(name)
        this.attached.delete(name)
      }
      for (const [name, handler] of next) {
        this.handlers.set(name, { id, handler })
        if (vm) this.attached.add(name)
      }
    })
  }
}
