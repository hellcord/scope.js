import { inPackages } from '../runtime/package-volume.ts'
export const lessons = '/mnt/hellcord'
export const readOnly = (path: string) =>
  inPackages(path) || path === lessons || path.startsWith(lessons + '/')
type Lesson = {
  name: string
  directory: boolean
  file: boolean
  hash?: string
  size: number
  mode: number
}
let loading: Promise<Map<string, Lesson>> | null
async function get(name: string) {
  const response = await fetch('/fs/' + name)
  if (!response.ok) throw Error('Не удалось загрузить учебные материалы')
  return response
}
async function index() {
  const rows = await (await get('manifest.json')).json()
  const entries = new Map<string, Lesson>()
  for (const { name, directory, hash, size } of rows) {
    if (
      !name.split('/').every((part: string) => part && part !== '.' && part !== '..') ||
      (!directory && !/^[a-f0-9]{64}$/.test(hash))
    )
      throw Error('Неверный каталог материалов')
    entries.set(lessons + '/' + name, {
      name: name.split('/').pop(),
      directory: !!directory,
      file: !directory,
      hash,
      size: size ?? 0,
      mode: directory ? 0o555 : 0o444,
    })
  }
  return entries
}
function volume() {
  return (loading ??= index().catch((error) => {
    loading = null
    throw error
  }))
}
export async function readLesson(path: string) {
  const item = (await volume()).get(path)
  if (!item?.file) throw Error('Файл урока не найден')
  const bytes = new Uint8Array(await (await get(item.hash + '.bin')).arrayBuffer())
  if (bytes.length !== item.size) throw Error('Файл урока загружен не полностью')
  return bytes
}
export async function listLessons(path: string) {
  const tree = await volume()
  if (path !== lessons && !tree.get(path)?.directory) throw Error('Папка урока не найдена')
  const rows = []
  for (const [key, entry] of tree)
    if (key.slice(0, key.lastIndexOf('/')) === path) rows.push({ ...entry })
  return rows
}
