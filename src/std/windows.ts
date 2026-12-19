export {
  arrange,
  capture,
  current,
  focusWindow,
  getWindow,
  hideAll,
  manage,
  recent,
  reset,
  runningCounts,
  tileVisible,
  type AppController,
  type Listen,
  type RendererContext,
  type ShellWindow,
} from '../desktop/windows.ts'
export type { SystemWindow } from '../runtime/package-runtime.ts'

import { openApp } from '../desktop/windows.ts'
import type { CoreApps } from '../desktop/controllers.ts'

// Trusted APIs may need a controller before dispatching a command to its window.
export function launch<K extends keyof CoreApps>(
  id: K,
  options?: { spawn?: boolean; pwd?: string },
): CoreApps[K] {
  const controller = openApp(id, false, options)
  if (!controller) throw Error('Не удалось запустить приложение · ' + id)
  return controller as CoreApps[K]
}
