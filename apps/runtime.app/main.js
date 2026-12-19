import { commands } from './commands.js'

import { Window, ipcMain } from 'std:main'
import { exec } from 'std:process'
const panel = new Window()
let output
let latest

ipcMain.handle('result', () => latest)
ipcMain.handle('check', async (_, key) => {
  // The renderer can only choose one of the known commands.
  const command = commands.find((item) => item.key === key)
  if (!command) throw Error('Неизвестная команда')
  const { file, args } = command
  const result = await exec(file, args)
  latest = { command: [file, ...args].join(' '), ...result }
  if (output) {
    await output.webContents.send('result', latest)
    await output.focus()
  } else {
    output = new Window({ title: 'Вывод Linux', width: 530, height: 300 })
    output.on('closed', () => {
      output = null
    })
    await output.loadFile('output.jsx')
  }
})

await panel.loadFile('panel.jsx')
