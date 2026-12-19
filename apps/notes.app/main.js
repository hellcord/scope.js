import { Window, ipcMain } from 'std:main'
const editor = new Window()
let stats
let text = ''

ipcMain.handle('text', () => text)
ipcMain.handle('changed', (_, value) => {
  text = value
  if (stats) return stats.webContents.send('update', text)
})
ipcMain.handle('stats', async () => {
  if (stats) return stats.focus()
  stats = new Window({ title: 'Статистика текста', width: 360, height: 245 })
  stats.on('closed', () => {
    stats = null
  })
  await stats.loadFile('stats.jsx')
})
editor.on('closed', () => stats?.close())
await editor.loadFile('renderer.jsx')
