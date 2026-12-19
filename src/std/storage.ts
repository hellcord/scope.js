import { emit } from './events.ts'
export { library } from '../filesystem/storage.ts'

export function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem('scope:' + key) ?? 'null') ?? fallback
  } catch {
    return fallback
  }
}
export function save(key: string, value: unknown) {
  try {
    localStorage.setItem('scope:' + key, JSON.stringify(value))
  } catch {
    emit('notice', 'Не удалось сохранить изменения. Проверьте свободное место в браузере.')
  }
}
