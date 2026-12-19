export type CoreApps = {
  monitor: import('../../apps/monitor.app/renderer.tsx').Controller
  editor: import('../../apps/editor.app/renderer.tsx').Controller
  files: import('../../apps/files.app/renderer.tsx').Controller
  terminal: import('../../apps/terminal.app/renderer.tsx').Controller
  browser: ReturnType<typeof import('../../apps/browser.app/renderer.tsx').browserApp>
  music: import('../../apps/music.app/renderer.tsx').Controller
  video: import('../../apps/video.app/renderer.tsx').Controller
  ast: import('../../apps/ast.app/renderer.tsx').Controller
}
type AppCommands = Partial<
  CoreApps['browser']['commands'] &
    CoreApps['editor']['commands'] &
    CoreApps['files']['commands'] &
    CoreApps['terminal']['commands'] &
    CoreApps['music']['commands'] &
    CoreApps['monitor']['commands']
>

// Windows may expose only the capabilities needed for the current view.
export interface AppController {
  commands?: AppCommands
  menu?: Record<string, unknown[][]>
  command?(name: string): void
  description?(): string
  beforeClose?(): boolean | Promise<boolean>
  quit?(): void
  close?(): void
  focus?(): void
  activated?(): void
  resize?(): void
  snapshot?(): { path?: string | null; base?: string | null; mode?: string; url?: string }
  restore?(state: unknown): void
  acceptTab?(data: unknown): void
  section?(name: string): void
  dropDirectory?(): string | null | undefined
  revealDirectory?(path: string): void
  openFile?(path: string): void | Promise<unknown>
  openPath?(path: string): void
  edit?(path: string, focus?: boolean): void
  navigate?(url: string): void
  show?(url: string): void
  address?(): string
  addFiles?(files: File[]): Promise<void>
  wallpaper?(file: File): Promise<void>
}
