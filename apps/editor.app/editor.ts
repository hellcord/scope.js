// The shell has already parsed quotes. Keep file names as individual arguments.
export default function code({
  args,
  cwd,
  open,
}: {
  args: string[]
  cwd: string
  open: (path: string, spawn: boolean) => void
}) {
  let spawn = false
  if (args[0] === '-n' || args[0] === '--new-window') {
    spawn = true
    args = args.slice(1)
  }
  if (args[0] === '--help' || args[0] === '-h') return 'code [-n] [файл | папка]\n'
  if (args[0] === '--') args = args.slice(1)
  if (args.length > 1) throw Error('code [-n] [файл | папка]')
  if (!args.length) return open('', true)
  const path = args[0]
  open(path.startsWith('/') ? path : cwd + '/' + path, spawn)
}
