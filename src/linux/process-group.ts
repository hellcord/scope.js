import type { KernelHandle } from 'unkernel/web'

// The guest's cgroup v2 follows forks, even across setsid and reparenting.
// Only the fixed membership operation needs guest privileges. The shell
// replaces itself with the original argv as the normal guest user.
const join = `
/usr/bin/sudo -n /bin/sh -ec 'echo "$1" > "$2/cgroup.procs"' scope "$$" "$1"
shift
exec "$@"
`
const cleanup = `
[ -d "$1" ] || exit 0
echo 1 > "$1/cgroup.kill"
for delay in 0.01 0.02 0.04 0.08 0.16 0.32; do
  /bin/rmdir "$1" 2>/dev/null && exit 0
  /bin/sleep "$delay"
done
/bin/rmdir "$1"
`

export async function inProcessGroup<T>(
  vm: KernelHandle,
  signal: AbortSignal,
  file: string,
  args: string[],
  run: (file: string, args: string[]) => Promise<T>,
): Promise<T> {
  signal.throwIfAborted()
  const path = '/sys/fs/cgroup/scope-' + crypto.randomUUID()
  const made = await vm.exec('/bin/mkdir', [path], { user: 'root' })
  if (made.exitCode !== 0) throw Error(made.stderr || 'Не удалось создать группу процессов')
  let stopping: Promise<void> | undefined
  function stop() {
    stopping ??= vm.exec('/bin/sh', ['-ec', cleanup, 'scope', path], { user: 'root' }).then((result) => {
      if (result.exitCode !== 0) throw Error(result.stderr || 'Не удалось завершить группу процессов')
    })
    return stopping
  }
  // Start cleanup even if a descendant is still holding the output pipe open.
  const abort = () => {
    void stop().catch(console.error)
  }
  signal.addEventListener('abort', abort, { once: true })
  try {
    signal.throwIfAborted()
    return await run('/bin/sh', ['-ec', join, 'scope', path, file, ...args])
  } finally {
    signal.removeEventListener('abort', abort)
    await stop()
  }
}
