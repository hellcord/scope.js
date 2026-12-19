import { Window, ipcMain } from 'std:main'
import { exec } from 'std:process'
import type { Entry } from './types.ts'

const list = new Window()
let entries: Entry[] = []

ipcMain.handle('list', async ({ sender }) => {
  if (sender !== list) throw Error('Запрос доступен только главному окну')
  entries = await exec('node', ['--', 'scan.mjs', '/apps', '/home/user/apps'], { cwd: '.' }).json<
    Entry[]
  >()
  return entries
})

ipcMain.handle('inspect', async ({ sender }, path) => {
  const item = entries.find((entry) => entry.path === path)
  if (sender !== list || !item) throw Error('Выберите приложение из списка')
  const win = new Window({ title: item.title, width: 420, height: 400 })
  try {
    await win.loadFile('details.tsx', item)
  } catch (error) {
    await win.close()
    throw error
  }
})
await list.loadFile('list.tsx')
