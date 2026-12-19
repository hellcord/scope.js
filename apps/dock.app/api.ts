import { names, pinnedApps } from 'std:catalog'
import { prefs, saveDockPins } from 'app:settings'

export function canPin(id: string) {
  return (
    typeof id === 'string' && id !== 'desktop' && !id.startsWith('draft_') && Object.hasOwn(names, id)
  )
}

export function dockChoices() {
  return Object.keys(names).filter(canPin)
}

export function pins() {
  return (prefs.dockPins ?? pinnedApps).filter(canPin)
}

export function changePins(ids: string[]) {
  const next = [...new Set(ids.filter(canPin))]
  const current = pins()
  if (next.length === current.length && next.every((id, i) => id === current[i])) return
  saveDockPins(next)
}

// Uninstall runs after the catalog entry disappears, even when Dock is stopped.
export function forgetPin(id: string) {
  if (prefs.dockPins?.includes(id)) saveDockPins(prefs.dockPins.filter((app) => app !== id))
}

export function movePin(id: string, index: number) {
  if (!canPin(id)) return
  const next = pins().filter((app) => app !== id)
  next.splice(index < 0 ? next.length : index, 0, id)
  changePins(next)
}

export async function pin(id: string) {
  if (!canPin(id)) throw Error('Приложение недоступно для закрепления')
  changePins([...pins(), id])
}

export async function unpin(id: string) {
  if (!canPin(id)) throw Error('Приложение недоступно для закрепления')
  changePins(pins().filter((app) => app !== id))
}

export async function list() {
  return pins()
}

export function pinAction(id: string) {
  return pins().includes(id)
    ? ['Открепить от дока', () => unpin(id), 'Minus']
    : ['Закрепить в доке', () => pin(id), 'Pin']
}
