import type { ProgramFactory } from './package-runtime.ts'
import panel from '../../apps/panel.app/manifest.json' with { type: 'json' }
import dock from '../../apps/dock.app/manifest.json' with { type: 'json' }
import desktop from '../../apps/desktop.app/manifest.json' with { type: 'json' }
import scenes from '../../apps/scenes.app/manifest.json' with { type: 'json' }
import files from '../../apps/files.app/manifest.json' with { type: 'json' }
import editor from '../../apps/editor.app/manifest.json' with { type: 'json' }
import browser from '../../apps/browser.app/manifest.json' with { type: 'json' }
import terminal from '../../apps/terminal.app/manifest.json' with { type: 'json' }
import monitor from '../../apps/monitor.app/manifest.json' with { type: 'json' }
import video from '../../apps/video.app/manifest.json' with { type: 'json' }
import music from '../../apps/music.app/manifest.json' with { type: 'json' }
import settings from '../../apps/settings.app/manifest.json' with { type: 'json' }
import ast from '../../apps/ast.app/manifest.json' with { type: 'json' }
import help from '../../apps/help.app/manifest.json' with { type: 'json' }
import timer from '../../apps/timer.app/manifest.json' with { type: 'json' }
import about from '../../apps/about.app/manifest.json' with { type: 'json' }
// The order here defines the system menu and default dock.
const system = [
  desktop,
  scenes,
  files,
  editor,
  browser,
  terminal,
  monitor,
  video,
  music,
  settings,
  ast,
  timer,
  help,
  about,
]
export interface AppSpec {
  id: string
  title: string
  icon: string
  main?: string
  commands?: Record<string, string>
  shell?: boolean
  isolated?: boolean
  packaged?: boolean
  dock?: boolean
  multiple?: boolean
  bottom?: boolean
  slot?: string
  size?: number[]
}
export const catalog: Record<string, AppSpec> = Object.fromEntries(system.map((spec) => [spec.id, spec]))
export const names = Object.fromEntries(Object.entries(catalog).map(([id, app]) => [id, app.title]))
export const pinnedApps = Object.keys(catalog).filter((id) => catalog[id].dock)

// Background services can be started by name without appearing in launcher lists.
export const serviceNames = Object.fromEntries([panel, dock].map(({ id, title }) => [id, title]))

// Keep lookup independent of the entry modules. Only the bootstrap loads system code.
export const factories: Record<string, ProgramFactory> = Object.create(null)
export function register(pkg: AppSpec, run: ProgramFactory) {
  catalog[pkg.id] = { id: pkg.id, title: pkg.title, size: pkg.size, icon: pkg.icon, packaged: true }
  names[pkg.id] = pkg.title
  factories[pkg.id] = run
}
export function unregister(id: string) {
  delete catalog[id]
  delete names[id]
  delete factories[id]
}
