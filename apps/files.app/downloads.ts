import { ask } from 'app:dialogs'
import { disk, home } from 'std:disk'
import { availablePath } from './file-actions.ts'
import { emit } from 'std:events'
import { notify } from 'app:panel'
import { fetchDownload } from 'std:network'

export const downloads = home + '/Downloads'
export async function downloadLink(dir = downloads, initial = '', task = fetchDownload) {
  if (disk.readOnly(dir)) return notify('Выберите папку с правом записи')
  const result = await ask('Загрузить по ссылке', initial, {
    symbol: 'Download',
    accept: 'Загрузить',
    placeholder: 'Введите ссылку https://…',
    message: 'Сохранить в ' + dir,
    task,
  })
  if (!result) return
  try {
    const target = await availablePath(dir, result.name)
    await disk.writeFile(target, result.data, true)
    notify('Сохранено · ' + target)
    return target
  } catch (e) {
    notify('Не удалось сохранить файл · ' + (e instanceof Error ? e.message : String(e)))
  }
}

export async function browserDownload(initial: string, task?: typeof fetchDownload) {
  if (await downloadLink(downloads, initial, task)) emit('open-directory', downloads)
}
