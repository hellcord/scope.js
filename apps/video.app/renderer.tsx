import type { SystemWindow } from 'std:windows'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { createPortal } from 'preact/compat'
import { FolderOpen, PanelRight, CodeXml } from 'lucide'
import { $ } from 'std:dom'
import { emit } from 'std:events'
import { read, save } from 'std:storage'
import { Button, Select } from 'std:ui'
import { playlist } from 'std:playlist'
import { files } from 'std:workspace'
const videos = [
  ['Блок или объект?', 'block.mp4', '0:44', 'examples/block.js'],
  ['Преобразование типов', 'types.mp4', '0:20', 'examples/types.js'],
  ['Главы плеера', 'chapters.mp4', '1:20'],
]
const rates = [0.5, 0.75, 1, 1.25, 1.5, 2]
const options = rates.map((value) => ({ value, label: value + '×' }))
export type Controller = Omit<ReturnType<typeof playlist>['lifecycle'], 'close'>

export default function Video({ root, bar, listen, controls }: SystemWindow) {
  const video = useRef<HTMLVideoElement>(null)
  const [catalog, setCatalog] = useState(() => read('videoCatalog', true))
  const [lesson, setLesson] = useState<string>()
  const [subtitles, setSubtitles] = useState(false)
  const [speed, setSpeed] = useState(() => {
    const value = read('speed', 1)
    return rates.includes(value) ? value : 1
  })
  useLayoutEffect(() => {
    const media = video.current!
    media.defaultPlaybackRate = media.playbackRate = speed
    save('speed', speed)
  }, [speed])
  useLayoutEffect(() => {
    const {
      lifecycle: { close, ...actions },
    } = playlist(root, bar, listen, videos, (item, i) => {
      setLesson(item.lesson)
      setSubtitles(i === 0)
      $('strong', bar).textContent = item.title
    })
    Object.assign(controls, actions)
    return close
  }, [])
  return (
    <>
      {createPortal(
        <>
          <Button
            action="catalog"
            label="Показать или скрыть каталог"
            icon={PanelRight}
            class={catalog ? 'active' : ''}
            aria-pressed={catalog}
            onClick={() => {
              save('videoCatalog', !catalog)
              setCatalog(!catalog)
            }}
          />
          <Button
            action="source"
            label="Открыть код урока"
            icon={CodeXml}
            hidden={!lesson || !files.has(lesson)}
            onClick={() => lesson && emit('edit', lesson)}
          >
            Код
          </Button>
          <Button action="openMedia" label="Открыть файл" icon={FolderOpen} />
        </>,
        $('.tools', bar),
      )}
      {createPortal(
        <Select
          aria-label="Скорость воспроизведения"
          value={speed}
          options={options}
          onValueChange={setSpeed}
        />,
        $('.end', bar),
      )}
      <video
        controls
        playsInline
        preload="metadata"
        ref={video}
        onRateChange={(e) => {
          const rate = e.currentTarget.playbackRate
          if (rates.includes(rate)) setSpeed(rate)
        }}
      >
        {subtitles && (
          <track label="Русский" kind="subtitles" srcLang="ru" src="/media/block.vtt" default />
        )}
      </video>
      <div class="playlist" hidden={!catalog} />
    </>
  )
}
