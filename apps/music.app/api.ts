import { canonical } from 'std:disk'
import { playerFor } from 'std:media'
import { launch, recent } from 'std:windows'

export async function play(path?: string) {
  if (path !== undefined) {
    const full = canonical(path)
    if (playerFor(full) !== 'music') throw Error('Выберите аудиофайл')
    const music = launch('music')
    if (!(await music.openFile(full, false))) throw Error('Не удалось открыть аудиофайл')
    return music.commands.play()
  }
  const music = recent('music')?.app ?? launch('music')
  await music.commands?.play?.()
}

export async function pause() {
  recent('music')?.app.commands?.pause?.()
}
