export const events = new EventTarget()
type Emit = <K extends string>(
  key: K,
  ...args: K extends keyof DesktopEvents
    ? undefined extends DesktopEvents[K]
      ? [value?: DesktopEvents[K]]
      : [value: DesktopEvents[K]]
    : [value?: unknown]
) => boolean
export const emit: Emit = (key: string, value?: unknown) =>
  events.dispatchEvent(new CustomEvent(key, { detail: value }))
type ChangedDocument = { path: string; text?: string; origin?: unknown; source?: string }
export type OpenRequest = {
  path: string
  pwd?: string
  app?: string
  spawn?: boolean
  range?: { start: number; end: number }
}
export type LaunchRequest = { id: string; pwd?: string; value?: string; spawn?: boolean }
export interface DesktopEvents {
  started: { id: string; pwd: string }
  settings: void
  programs: void
  arrange: void
  'dock-change': void
  'dock-settings': void
  'scene-selection': void
  'request-timer-status': void
  'timer-status': string
  notice: string
  'new-window': string
  'run-bundle': string
  'preview-package': string
  'video-key': string
  terminated: string
  linux: typeof import('../linux/linux.ts').runtime
  processes: ReturnType<typeof import('../linux/processes.ts').listProcesses>
  'focus-window': ReturnType<typeof import('../desktop/windows.ts').current>
  file: ChangedDocument
  document: ChangedDocument
  directory: { path: string; exists: boolean; source: string }
  rename: { path: string; next: string }
  'document-moved': { path: string; next: string }
  'move-entry': { from: string; to: string }
  'home-change': { paths: string[]; source: string; move?: { from: string; to: string } }
  mute: boolean
  scenes: number
  'scene-deleted': number
  'scene-moved': [number, number]
  'save-scene': number | undefined
  launch: LaunchRequest
  'open-file': OpenRequest
  'open-local-app': { dir: string; id?: string }
  select: { path: string; start: number; end: number }
  control: [string, (string | number)?]
  pin: { app: string } | { file: string } | { folder: string }
}
type Payload<K extends string> = K extends keyof DesktopEvents ? DesktopEvents[K] : string
export function on<K extends string>(key: K, fn: (detail: Payload<K>) => void, signal?: AbortSignal) {
  events.addEventListener(key, (event) => fn((event as CustomEvent<Payload<K>>).detail), { signal })
}
