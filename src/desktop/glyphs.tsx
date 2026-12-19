import { catalog } from '../runtime/catalog.ts'
import { playerFor } from '../filesystem/file-types.ts'
import {
  House,
  Library,
  HardDrive,
  FolderPlus,
  LockKeyhole,
  Clipboard,
  Scissors,
  Info,
  Monitor,
  ArrowUp,
  ArrowDown,
  Eye,
  Columns2,
  Search,
  Square,
  Activity,
  RotateCcw,
  PanelRight,
  PanelBottom,
  Copy,
  Pin,
  Minus,
  Plus,
  Maximize,
  ArrowUpRightFromSquare,
  Play,
  Pause,
  PanelLeft,
  Network,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  FileArchive,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  Trash2,
  Pencil,
  Upload,
  Download,
  RotateCw,
  Globe,
  SquareTerminal,
  ArrowLeft,
  ArrowRight,
  SlidersHorizontal,
  CodeXml,
  Check,
  Braces,
  SkipBack,
  SkipForward,
  Music2,
  Repeat,
  Volume2,
  VolumeX,
  Film,
  PanelsTopLeft,
  RefreshCw,
  X,
} from 'lucide'
const icons = {
  House,
  Library,
  HardDrive,
  FolderPlus,
  LockKeyhole,
  Clipboard,
  Scissors,
  Info,
  Monitor,
  ArrowUp,
  ArrowDown,
  Eye,
  Columns2,
  Search,
  Square,
  Activity,
  RotateCcw,
  PanelRight,
  PanelBottom,
  Copy,
  Pin,
  Minus,
  Plus,
  Maximize,
  ArrowUpRightFromSquare,
  Play,
  Pause,
  PanelLeft,
  Network,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  FileArchive,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  Trash2,
  Pencil,
  Upload,
  Download,
  RotateCw,
  Globe,
  SquareTerminal,
  ArrowLeft,
  ArrowRight,
  SlidersHorizontal,
  CodeXml,
  Check,
  Braces,
  SkipBack,
  SkipForward,
  Music2,
  Repeat,
  Volume2,
  VolumeX,
  Film,
  PanelsTopLeft,
  RefreshCw,
  X,
}

export function fileSymbol(name: string) {
  const player = playerFor(name)
  if (player) return { icon: player === 'video' ? 'Film' : 'Music2' }
  const ext = name.split('.').pop()!.toLowerCase()
  if (['ts', 'tsx'].includes(ext)) return { kind: 'js', text: 'TS' }
  if (['js', 'mjs', 'cjs', 'jsx'].includes(ext)) return { kind: 'js', text: 'JS' }
  if (ext === 'css') return { kind: 'css', text: '#' }
  if (ext === 'html') return { kind: 'html', text: '<>' }
  return { icon: ext === 'json' ? 'Braces' : 'FileText' }
}
export function Icon({ name, size = 16 }: { name: string; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      {icons[name as keyof typeof icons].map(([tag, attrs], i) => {
        const Tag = tag as keyof SVGElementTagNameMap
        return <Tag key={i} {...attrs} />
      })}
    </svg>
  )
}

export function Tool({
  action,
  label,
  symbol,
  size = 16,
  onClick = undefined,
  pressed = undefined,
}: {
  action: string
  label: string
  symbol: string
  size?: number
  onClick?: () => void
  pressed?: boolean
}) {
  return (
    <button
      data-action={action}
      aria-label={label}
      title={label}
      onClick={onClick}
      aria-pressed={pressed}
    >
      <Icon name={symbol} size={size} />
    </button>
  )
}

const glyphs: Record<string, [string, import('preact').ComponentChildren]> = {
  timer: [
    '#ffbf8b',
    <>
      <circle cx="16" cy="18" r="11" fill="#ad4835" stroke="currentColor" />
      <path d="M13 3h6m-3 0v4m9 2 2-2M16 11v7l4 2" stroke="#fff1d2" stroke-linecap="round" />
    </>,
  ],
  notes: [
    '#ffda78',
    <>
      <path d="M6 4h20v24H6Z" fill="#d28750" stroke="currentColor" />
      <path d="M8 9h16v17H8z" fill="#ffefc2" />
      <path d="M11 14h10m-10 4h10m-10 4h6" stroke="#996245" />
      <path d="M12 2v5m8-5v5" stroke="currentColor" />
    </>,
  ],
  scenes: [
    '#e8c1ff',
    <>
      <path d="M4 10h24v17H4z" fill="#6043bb" stroke="currentColor" />
      <path d="M4 16h24M11 16v11M21 16v11" stroke="#dac4ff" />
      <path d="m3 7 24-5 1 4-24 5z" fill="currentColor" />
      <path d="m9 6 3 3m5-5 3 3" stroke="#6b4db4" />
      <path d="m14 18 5 3-5 3z" fill="white" />
    </>,
  ],
  folder: [
    '#feda87',
    <>
      <path fill="#ed934e" d="M2 9a3 3 0 0 1 3-3h8l4 4h11a2 2 0 0 1 2 2v14H2z" />
      <path d="M5 13h22v11H5z" fill="white" />
      <path d="M1 15h30l-2 12H3z" fill="currentColor" />
    </>,
  ],
  files: [
    '#6cc6ff',
    <>
      <path
        d="M3 9a3 3 0 0 1 3-3h7l4 4h10a2 2 0 0 1 2 2v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3Z"
        fill="#4385dc"
      />
      <path d="M5 13h22v8H5z" fill="#e1f7ff" />
      <path d="M2 16h28l-3 11H5Z" fill="currentColor" />
      <path stroke="#155496" d="M8 20h6" />
    </>,
  ],
  editor: [
    '#b79bff',
    <>
      <path d="m11 5-9 11 9 11h6L8 16l9-11zm10 0h-6l9 11-9 11h6l9-11z" fill="currentColor" />
      <path d="m19 4-6 24" stroke="#f4dcff" stroke-width="2.6" />
    </>,
  ],
  browser: [
    '#64e2d4',
    <>
      <circle cx="16" cy="16" r="11" fill="#278aa2" stroke="currentColor" />
      <path d="M5 16h22M16 5c-7 6-7 16 0 22 7-6 7-16 0-22" stroke="currentColor" />
      <path d="M2 21c-3 9 30-7 28-10" stroke="#fff4b1" />
      <circle cx="26" cy="15" r="2" fill="#fff4b1" />
    </>,
  ],
  monitor: [
    '#7cf3c1',
    <>
      <rect x="2" y="5" width="28" height="22" rx="4" fill="#18454e" stroke="currentColor" />
      <path d="M5 17h5l3-7 5 12 3-7h6" stroke="currentColor" stroke-width="2.4" />
    </>,
  ],
  terminal: [
    '#95f4bf',
    <>
      <path d="M3 7h26v19H3Z" fill="#182e36" stroke="currentColor" />
      <path stroke="currentColor" d="m8 13 4 4-4 4m8 0h7" />
      <path d="M20 7h5" stroke="#ceffe6" />
    </>,
  ],
  video: [
    '#ff957e',
    <>
      <path d="M4 10h24v16H4z" fill="#d95a6a" />
      <path d="m3 7 24-4 1 5-24 4z" fill="currentColor" />
      <path stroke="#682e59" d="m8 7 3 3m5-4 3 3" />
      <path d="m13 13 8 5-8 5Z" fill="#ffe2c0" />
    </>,
  ],
  music: [
    '#ff84c4',
    <>
      <path stroke="currentColor" stroke-width="4" d="M4 14v4m6-10v16m6-20v24m6-18v12m6-8v4" />
      <path d="M16 4v13m-6-9v5m12-3v5" stroke="#ffe0a2" stroke-width="4" />
    </>,
  ],
  settings: [
    '#c9d2fa',
    <>
      <path d="M5 8h22M5 16h22M5 24h22" stroke="currentColor" />
      <g fill="#4a4b8c" stroke="currentColor">
        <circle cx="12" cy="8" r="3" />
        <circle cx="22" cy="16" r="3" />
        <circle cx="10" cy="24" r="3" />
      </g>
    </>,
  ],
}
const symbols = new Map([
  ['ast', 'Network'],
  ['desktop', 'PanelsTopLeft'],
  ['dock', 'PanelBottom'],
  ['panel', 'Columns2'],
  ['about', 'Activity'],
  ['help', 'Library'],
  ['dialogs', 'Copy'],
])

export function Glyph({ name }: { name: string }) {
  if (!Object.hasOwn(glyphs, name)) return <Icon name={symbols.get(name) || 'PanelsTopLeft'} size={23} />
  const [color, art] = glyphs[name]
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      fill="none"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      style={{ color }}
    >
      {art}
    </svg>
  )
}
export function AppIcon({ id }: { id: string }) {
  return <Glyph name={catalog[id]?.icon || id} />
}

export function FileIcon({ name }: { name: string }) {
  const symbol = fileSymbol(name)
  return symbol.icon ? (
    <Icon name={symbol.icon} size={15} />
  ) : (
    <b aria-hidden="true" class={symbol.kind}>
      {symbol.text}
    </b>
  )
}
