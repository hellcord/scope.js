import { Icon } from 'std:glyphs'
import type { PromptOptions } from './api.ts'

type Props = Pick<
  PromptOptions<unknown>,
  'title' | 'symbol' | 'danger' | 'message' | 'info' | 'value' | 'placeholder' | 'accept'
>
export function Prompt({ title, symbol, danger, message, info, value, placeholder, accept }: Props) {
  return (
    <form noValidate>
      <header>
        <Icon name={symbol || (danger ? 'Trash2' : 'Pencil')} size={18} />
        <h2 id="dialog-title">{title}</h2>
        <button type="button" aria-label="Закрыть">
          <Icon name="X" />
        </button>
      </header>
      <p id="dialog-message">{message}</p>
      <input
        aria-labelledby="dialog-title"
        aria-describedby="dialog-error"
        autoComplete="off"
        spellcheck={false}
        hidden={value === undefined}
        defaultValue={value}
        placeholder={placeholder}
      />
      <small id="dialog-error" role="alert" />
      <div>
        <button type="button" hidden={info}>
          Отмена
        </button>
        <button type="submit" class={danger ? 'danger' : undefined}>
          {accept}
        </button>
      </div>
    </form>
  )
}
