import { useState } from 'preact/hooks'
import { ipcRenderer } from 'std:renderer'
import { Button, Stack, Select, Switch, Field } from 'std:ui'
import type { Entry } from './types.ts'
import './style.css'

export default function Inventory() {
  const [items, setItems] = useState<Entry[] | null>(null)
  const [dir, setDir] = useState('/apps')
  const [query, search] = useState('')
  const [commands, filter] = useState(false)
  const [busy, working] = useState(false)
  const [error, showError] = useState('')
  const shown = items?.filter(
    (item) =>
      item.dir === dir &&
      (!commands || item.commands.length > 0) &&
      [item.title, item.path, ...item.commands]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  async function load(path?: string) {
    working(true)
    showError('')
    try {
      if (path) await ipcRenderer.invoke('inspect', path)
      else setItems(await ipcRenderer.invoke<Entry[]>('list'))
    } catch (e) {
      showError(e instanceof Error ? e.message : String(e))
    } finally {
      working(false)
    }
  }
  return (
    <Stack style={{ padding: 16 }}>
      <Stack direction="row">
        <Select
          aria-label="Каталог"
          value={dir}
          onValueChange={setDir}
          options={[
            { value: '/apps', label: 'Системные' },
            { value: '/home/user/apps', label: 'Мои программы' },
          ]}
        />
        <Button variant="primary" disabled={busy} onClick={() => load()}>
          {items ? 'Обновить' : 'Прочитать из Linux'}
        </Button>
      </Stack>
      <Field
        label="Поиск"
        type="search"
        placeholder="Название, папка или команда"
        value={query}
        onValueChange={search}
      />
      <Switch label="Только с командами Bash" checked={commands} onValueChange={filter} />
      <div role="status">
        {error ||
          (busy
            ? 'Подождите…'
            : shown
              ? 'Найдено · ' + shown.length
              : 'Скрипт Node.js прочитает манифесты в /apps и ~/apps. Нажмите «Прочитать из Linux».')}
      </div>
      <Stack gap={6}>
        {shown?.map((item) => (
          <Button key={item.path} disabled={busy} onClick={() => load(item.path)}>
            <strong>{item.title}</strong>
            <small>{item.commands.join(', ') || item.path.split('/').pop()}</small>
          </Button>
        ))}
      </Stack>
    </Stack>
  )
}
