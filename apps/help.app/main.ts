import { Window, ipcMain } from 'std:main'
import { names } from 'std:catalog'
import { emit } from 'std:events'

const destinations = [
  'files',
  'editor',
  'ast',
  'browser',
  'terminal',
  'monitor',
  'video',
  'scenes',
  'timer',
  'settings',
]

const titles = Object.fromEntries(destinations.map((id) => [id, names[id]]))
ipcMain.handle('open', (_, id) => {
  if (typeof id !== 'string' || !destinations.includes(id)) throw Error('Нет такого раздела справки')
  emit('open', id)
})
await new Window().loadFile('renderer.tsx', { titles })
