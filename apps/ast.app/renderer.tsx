import { render } from 'preact'
import { createPortal } from 'preact/compat'
import { useLayoutEffect } from 'preact/hooks'
import { Icon } from 'std:glyphs'
import type { Listen, RendererContext, SystemWindow } from 'std:windows'
import { disk, projectPath, canonical, root } from 'std:disk'
import { filePicker } from 'app:files'
import './ast.css'
import { parse } from 'acorn'
import { isJS, files } from 'std:workspace'
import { $, bind } from 'std:dom'
import { emit } from 'std:events'
import { notify } from 'app:panel'

function parseSource(source: string, mode: string) {
  const tokens: import('acorn').Token[] = []
  const options: import('acorn').Options = {
    ecmaVersion: 'latest',
    sourceType: mode === 'module' ? 'module' : 'script',
    onToken: tokens,
  }
  if (mode === 'auto') {
    options.sourceType = 'script'
    try {
      return { ast: parse(source, options), tokens }
    } catch (error) {
      if (!/import|export|await/.test(source)) throw error
      tokens.length = 0
      options.sourceType = 'module'
    }
  }
  return { ast: parse(source, options), tokens }
}
function nodeButton({ start, end }: Pick<import('acorn').Node, 'start' | 'end'>, title: string) {
  return (
    <button data-from={start} data-to={end}>
      {title}{' '}
      <small>
        {start}–{end}
      </small>
    </button>
  )
}
function branch(
  node: import('acorn').Node & { name?: string; raw?: string },
  depth = 0,
  index = 0,
): import('preact').VNode {
  const children = Object.values(node)
    .flat()
    .filter((child) => typeof (child as { type?: string })?.type === 'string')
  const label = node.type + (node.name ? ' ' + node.name : node.raw ? ' ' + node.raw : '')
  const row = nodeButton(node, label)
  const key = node.type + ':' + node.start + ':' + index
  if (!children.length) return <div key={key}>{row}</div>
  return (
    <div class="ast-branch" key={key}>
      {row}
      <details open={depth < 3}>
        <summary aria-label={'Дочерние узлы · ' + label} />
        <div>{children.map((child, i) => branch(child, depth + 1, i))}</div>
      </details>
    </div>
  )
}

export type Controller = ReturnType<typeof setupAst>
export default function Ast({ root, bar, listen, ctx, controls }: SystemWindow) {
  useLayoutEffect(() => {
    const { close, ...controller } = setupAst(root, bar, listen, ctx)
    Object.assign(controls, controller)
    return close
  }, [])
  return (
    <>
      {createPortal(
        <button data-action="open" title="Открыть файл" aria-label="Открыть файл">
          <Icon name="FolderOpen" />
          Открыть
        </button>,
        $('.tools', bar),
      )}
      <div class="ast-head">
        <button data-mode="tree">Дерево</button>
        <button data-mode="json">JSON</button>
        <button data-mode="tokens">Токены</button>
        <span class="space" />
        <button data-action="copy" title="Скопировать JSON" aria-label="Скопировать JSON">
          <Icon name="Copy" size={14} />
        </button>
        <select class="scope-select" aria-label="Тип исходного кода">
          <option value="auto">Авто</option>
          <option>script</option>
          <option>module</option>
        </select>
      </div>
      <div class="tree" />
      <footer>
        <span class="ast-file" />
        <span class="space" />
        <span class="stats" role="status" />
      </footer>
    </>
  )
}

function setupAst(el: HTMLElement, bar: HTMLElement, listen: Listen, ctx: RendererContext) {
  let active = ctx.read<string | null>('source', null),
    revision = 0
  const tree = $('.tree', el),
    sourceType = $<HTMLSelectElement>('select', el),
    stats = $('.stats', el),
    copy = $<HTMLButtonElement>('[data-action=copy]', el)
  let mode = 'tree',
    timer: number | undefined,
    parsed: ReturnType<typeof parseSource> | null,
    source: string | undefined
  function json() {
    return JSON.stringify(parsed?.ast, (_, v) => (typeof v === 'bigint' ? String(v) : v), 2)
  }
  function draw() {
    for (const b of el.querySelectorAll<HTMLElement>('[data-mode]')) {
      const selected = mode === b.dataset.mode
      b.classList.toggle('active', selected)
      b.setAttribute('aria-pressed', String(selected))
    }
    if (!parsed) return
    const result =
      mode === 'json'
        ? json()
        : mode === 'tree'
          ? branch(parsed.ast)
          : parsed.tokens.map((t) => (
              <div key={t.type.label + ':' + t.start}>
                {nodeButton(t, t.type.label + ' ' + (('value' in t ? t.value : undefined) ?? ''))}
              </div>
            ))
    $('.selected', tree)?.classList.remove('selected')
    render(<div key={active + ':' + mode}>{result}</div>, tree)
  }
  const picker = filePicker(
    el,
    $<HTMLButtonElement>('[data-action=open]', bar),
    (path: string) => openFile(root + '/' + path),
    {
      signal: ctx.signal,
      accept: (path) => isJS(path) && files.has(path),
    },
  )
  function openFile(path: string | null) {
    active = path
    ctx.save('source', path)
    tree.scrollTop = 0
    return refresh()
  }
  function select(start: number, end: number) {
    if (active !== null) emit('select', { path: active, start, end })
  }
  async function refresh() {
    const stamp = ++revision
    clearTimeout(timer)
    const key = active && projectPath(active)
    $('.ast-file', el).textContent = key ?? active ?? ''
    source = undefined
    parsed = null
    copy.disabled = true
    stats.textContent = ''
    if (active && isJS(active)) {
      if (key !== null) source = files.get(key)
      else {
        render('Загрузка…', tree)
        const text = await disk.readFile(active, 'utf8').catch(() => undefined)
        if (stamp !== revision) return
        source = text
      }
    }
    if (source === undefined) {
      render(
        <>
          <p>Выберите JavaScript-файл для анализа.</p>
          <button data-action="files" title="Открыть файл">
            <Icon name="FolderOpen" />
            Открыть файл
          </button>
        </>,
        tree,
      )
      return
    }
    try {
      parsed = parseSource(source, sourceType.value)
      copy.disabled = false
      stats.textContent = parsed.ast.sourceType + ' · ' + (parsed.tokens.length - 1) + ' ток.'
      draw()
    } catch (caught) {
      const error = (caught instanceof Error ? caught : Error(String(caught))) as Error & {
        loc?: { line: number }
        pos: number
      }
      render(
        <>
          {error.loc && (
            <>
              <button onClick={() => select(error.pos, error.pos)}>
                Перейти к строке {error.loc.line}
              </button>
              {'\n'}
            </>
          )}
          <span role="alert">{error.message}</span>
        </>,
        tree,
      )
    }
  }
  $('.ast-head', el).onclick = (e) => {
    const next = (e.target as HTMLElement).dataset.mode
    if (!next) return
    mode = next
    tree.scrollTop = 0
    draw()
  }
  bind(el, {
    files: picker.file,
    copy: async () => {
      try {
        await navigator.clipboard.writeText(json())
        notify('JSON скопирован')
      } catch {
        notify('Откройте JSON и скопируйте текст вручную')
      }
    },
  })
  tree.onclick = (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-from]')
    if (!b || !active) return
    e.preventDefault()
    const key = projectPath(active)
    if (key !== null && source !== files.get(key)) return refresh()
    $('.selected', tree)?.classList.remove('selected')
    b.classList.add('selected')
    select(Number(b.dataset.from), Number(b.dataset.to))
  }
  sourceType.onchange = refresh
  listen('rename', ({ path, next }) => {
    const key = active && projectPath(active)
    if (key === path || key?.startsWith(path + '/')) openFile(root + '/' + next + key.slice(path.length))
  })
  listen('move-entry', ({ from, to }) => {
    const old = canonical(from)
    if (active === old || active?.startsWith(old + '/'))
      openFile(canonical(to) + active.slice(old.length))
  })
  listen('disk', (path) => {
    if (active && projectPath(active) === null && canonical(path) === active) refresh()
  })
  listen('file', ({ path }) => {
    if (!active || path !== projectPath(active)) return
    copy.disabled = true
    clearTimeout(timer)
    timer = setTimeout(refresh, 160)
  })
  draw()
  refresh()
  return {
    openFile,
    commands: { open: picker.file, quick: picker.quick },
    description: () => active,
    snapshot: () => ({ path: active, mode, type: sourceType.value }),
    restore(snapshot: { mode: string; path: string | null; type: string }) {
      mode = snapshot.mode
      sourceType.value = snapshot.type
      parsed = null
      draw()
      openFile(snapshot.path)
    },
    close() {
      revision++
      clearTimeout(timer)
      render(null, tree)
    },
  }
}
