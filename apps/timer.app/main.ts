import { Window, ipcMain, app, desktop } from 'std:main'

const win = new Window()
if (desktop && app.signal) {
  const { emit, on, notify } = desktop
  let status = ''
  const publish = () => emit('timer-status', status)
  on('request-timer-status', publish, app.signal)
  app.signal.addEventListener('abort', () => emit('timer-status', ''), { once: true })
  ipcMain.handle('status', (_, text, done) => {
    if (typeof text !== 'string' || text.length > 40 || typeof done !== 'boolean') return
    status = text
    publish()
    if (done && !document.body.classList.contains('record')) notify('Время вышло')
  })
  publish()
  await win.loadFile('renderer.tsx', { reportStatus: true })
} else {
  await win.loadFile('renderer.tsx')
}
