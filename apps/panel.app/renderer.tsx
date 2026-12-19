import { render } from 'preact'
import { Tool } from 'std:glyphs'
const trigger = { 'aria-haspopup': 'menu', 'aria-controls': 'menu', 'aria-expanded': 'false' } as const
export function topBar(root: HTMLElement, muted: boolean) {
  render(
    <>
      <button id="logo" title="Приложения" {...trigger}>
        <img src="/scope.svg" alt="" />
        Scope.js
      </button>
      <div class="app-menubar" />
      <span class="space" />
      <Tool
        action="volume"
        label="Звук плееров"
        symbol={muted ? 'VolumeX' : 'Volume2'}
        size={17}
        pressed={!muted}
      />
      <Tool action="full" label="Во весь экран" symbol="Maximize" />
      <Tool action="settings" label="Настройки" symbol="SlidersHorizontal" size={17} />
      <button id="timer-status" title="Открыть Timer" hidden />
      <time />
    </>,
    root,
  )
}

export function menuBar(
  root: HTMLElement,
  title: string,
  groups: string[],
  choose: (button: HTMLButtonElement, name?: string) => void,
) {
  render(
    <>
      <strong>{title}</strong>
      {groups.map((name) => (
        <button
          key={name}
          class="menu-button"
          {...trigger}
          onClick={(e) => choose(e.currentTarget, name)}
        >
          {name}
        </button>
      ))}
      <button class="overflow-menu" {...trigger} onClick={(e) => choose(e.currentTarget)}>
        Ещё
      </button>
    </>,
    root,
  )
}
