import { Window, ipcMain, app } from 'std:main'
import { emit, on } from 'std:events'
import { packageRoot } from 'std:volume'
import { runtime } from 'std:linux'
import { version } from 'std:system'
import { FileText, CodeXml } from 'lucide'

ipcMain.handle('help', () => {
  emit('open', 'help')
})
ipcMain.handle('sources', () => {
  emit('open-directory', packageRoot)
})
// Keep the frame sandboxed. Only the two shipped destinations can be opened.
const links = { licenses: '/_linux/licenses.txt', unkernel: 'https://github.com/pithings/unkernel' }
for (const [name, url] of Object.entries(links)) {
  ipcMain.handle(name, () => {
    window.open(url, '_blank', 'noopener,noreferrer')
  })
}
const win = new Window()
await win.loadFile('renderer.tsx', { version, links, message: runtime.message, FileText, CodeXml })
if (!app.signal?.aborted) {
  const update = () => win.webContents.send('status', runtime.message)
  on('linux', update, app.signal)
  await update()
}
