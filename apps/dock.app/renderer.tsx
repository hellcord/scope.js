import { render } from 'preact';
import { AppIcon } from 'std:glyphs';
import { canPin, pins } from './api.ts';
import { prefs } from 'app:settings';
import { names } from 'std:catalog';

export function renderDock(root: HTMLElement, counts: Map<string, number>) {
  const ids = pins();
  const pinned = ids.length;
  if (prefs.showRunning)
    for (const id of counts.keys())
      if (!ids.includes(id) && canPin(id)) ids.push(id);
  dockItems(root, ids, pinned, counts);
  root.classList.toggle('crowded', ids.length * (prefs.dockSize + 14) + 52 > innerWidth);
}

function dockItems(root: HTMLElement, ids: string[], pinned: number, counts: Map<string, number>) {
  render(
    ids.map((id, index) => {
      const count = counts.get(id) || 0;
      return (
        <button
          key={id}
          draggable
          data-id={id}
          data-count={count > 1 ? count : undefined}
          aria-label={names[id]}
          class={[count ? 'running' : '', index === pinned && pinned ? 'separate' : ''].join(' ').trim()}
        >
          <span>
            <AppIcon id={id} />
          </span>
          <small>{names[id]}</small>
        </button>
      );
    }),
    root,
  );
}
