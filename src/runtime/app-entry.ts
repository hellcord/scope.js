export const missingEntry = 'У программы нет точки входа'

// A file in a bundle is never executable solely because of its name.
export function entryError(
  spec: { main?: string; entry?: string; shell?: boolean; service?: boolean },
  read: (path: string) => string | undefined,
) {
  if (spec?.shell || spec?.service) return missingEntry + ' для самостоятельного запуска'
  const main = spec?.main
  const entry = main === undefined ? spec?.entry : main
  if (typeof entry !== 'string' || !entry.trim())
    return missingEntry + '. Укажите main или entry в manifest.json.'
  if (entry.includes('\\') || entry.split('/').some((part) => !part || part === '.' || part === '..'))
    return missingEntry + '. Укажите путь внутри пакета.'
  if (
    main !== undefined
      ? !/\.(?:m?js|ts)$/.test(main) || (spec.entry !== undefined && spec.entry !== main)
      : !entry.endsWith('.html')
  )
    return missingEntry + '. Проверьте main (JS или TS) или entry (HTML).'
  if (!read(entry)?.trim()) return missingEntry + '. Файл отсутствует или пуст · ' + entry
}

// Always return a display name, including for incomplete packages.
export function applicationInfo(path: string, read: (path: string) => string | undefined) {
  const source = read('manifest.json')
  let spec
  try {
    if (source) spec = JSON.parse(source)
  } catch {
    // The package remains selectable for copying and inspecting its contents.
  }
  const { id, title, icon, service, shell } = spec || {}
  return {
    id: typeof id === 'string' && /^[a-z][a-z0-9_]*$/.test(id) ? id : undefined,
    title:
      typeof title === 'string' && title.trim() ? title : path.split('/').pop()!.slice(0, -4) || '.app',
    icon: typeof icon === 'string' ? icon : typeof id === 'string' ? id : 'apps',
    commands:
      spec?.commands && typeof spec.commands === 'object' && !Array.isArray(spec.commands)
        ? Object.keys(spec.commands)
        : [],
    role: service ? 'Служба' : shell ? 'Оболочка' : null,
    error: spec
      ? entryError(spec, read)
      : missingEntry + (source ? '. Проверьте manifest.json.' : '. Не найден manifest.json.'),
  }
}
