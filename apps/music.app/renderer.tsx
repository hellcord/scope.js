import './music.css'
import type { SystemWindow } from 'std:windows'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { createPortal } from 'preact/compat'
import { FolderOpen, Play, Pause, Volume2, VolumeX, SkipBack, SkipForward, Repeat } from 'lucide'
import { $ } from 'std:dom'
import { read, save } from 'std:storage'
import { playlist, time } from 'std:playlist'
import { Button, Range } from 'std:ui'

const songs = [
  ['Afterglow', '0.mp3', '0:46'],
  ['Blue Hour', '1.mp3', '0:38'],
  ['Moonrise', '2.mp3', '0:54'],
]
export type Controller = Omit<ReturnType<typeof playlist>['lifecycle'], 'close'>

export default function Music({ root, bar, listen, controls }: SystemWindow) {
  const audio = useRef<HTMLAudioElement>(null)
  const queue = useRef<ReturnType<typeof playlist>>()
  const [track, setTrack] = useState({ title: '', local: false, index: 0 })
  const [paused, setPaused] = useState(true)
  const [repeat, setRepeat] = useState(() => read('repeat', false))
  const [volume, setVolume] = useState(1)
  const [silent, setSilent] = useState(false)
  const [position, setPosition] = useState(0)
  const [duration, setDuration] = useState(0)

  function updateVolume() {
    const media = audio.current
    if (!media) return
    setVolume(media.volume)
    setSilent(media.muted || !media.volume)
  }
  function updateTime() {
    const media = audio.current
    if (!media) return
    setPosition(media.currentTime)
    setDuration(Number.isFinite(media.duration) ? media.duration : 0)
  }
  useLayoutEffect(() => {
    const current = playlist(root, bar, listen, songs, (item, index) =>
      setTrack({ title: item.title, local: !!item.local, index }),
    )
    queue.current = current
    const { close, ...actions } = current.lifecycle
    Object.assign(controls, actions)
    updateVolume()
    return () => {
      queue.current = undefined
      close()
    }
  }, [])
  function toggleMute() {
    const media = audio.current!
    if (!media.volume) {
      media.volume = 0.5
      media.muted = false
    } else media.muted = !media.muted
  }
  return (
    <>
      {createPortal(
        <Button action="openMedia" label="Открыть файл" icon={FolderOpen} />,
        $('.tools', bar),
      )}
      <audio
        ref={audio}
        preload="metadata"
        loop={repeat}
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(true)}
        onVolumeChange={updateVolume}
        onTimeUpdate={updateTime}
        onLoadedMetadata={updateTime}
        onEmptied={updateTime}
      />
      <div class="album">
        <div class="cover" style={{ filter: 'hue-rotate(' + track.index * 65 + 'deg)' }} />
        <div>
          <h2>{track.title}</h2>
          <span>{track.local ? 'Моя музыка' : 'Scope Sessions'}</span>
        </div>
      </div>
      <div class="seek">
        <Range
          max={1000}
          value={duration ? (1000 * position) / duration : 0}
          disabled={!duration}
          aria-label="Позиция"
          formatValue={() => time(position) + ' из ' + time(duration)}
          onValueChange={(v) => {
            if (duration) audio.current!.currentTime = (duration * v) / 1000
          }}
        />
        <div>
          <span>{time(position)}</span>
          <span class="space" />
          <span>{time(duration)}</span>
        </div>
      </div>
      <div class="controls">
        <Button
          action="prev"
          label="Предыдущий"
          icon={SkipBack}
          onClick={() => queue.current?.step(-1)}
        />
        <Button
          action="play"
          label={paused ? 'Воспроизвести' : 'Пауза'}
          icon={paused ? Play : Pause}
          onClick={() => queue.current?.toggle()}
        />
        <Button
          action="next"
          label="Следующий"
          icon={SkipForward}
          onClick={() => queue.current?.step(1)}
        />
      </div>
      <div class="volume">
        <Button
          action="mute"
          label="Без звука"
          icon={silent ? VolumeX : Volume2}
          aria-pressed={silent}
          onClick={toggleMute}
        />
        <Range
          value={volume * 100}
          aria-label="Громкость"
          onValueChange={(v) => {
            if (!queue.current?.muted) audio.current!.muted = false
            audio.current!.volume = v / 100
          }}
        />
        <span class="space" />
        <Button
          action="repeat"
          label="Повтор трека"
          icon={Repeat}
          class={repeat ? 'active' : ''}
          aria-pressed={repeat}
          onClick={() => {
            save('repeat', !repeat)
            setRepeat(!repeat)
          }}
        />
      </div>
      <div class="playlist" />
    </>
  )
}
