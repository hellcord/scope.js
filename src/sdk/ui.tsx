import type { ComponentChildren, JSX, Ref } from 'preact'
import type { IconNode } from 'lucide'
import { useCallback, useId, useState, useLayoutEffect, useRef } from 'preact/hooks'

export type ButtonProps = JSX.IntrinsicElements['button'] & {
  action?: string
  label?: string
  icon?: IconNode
  variant?: 'default' | 'primary'
}
export type StackProps = Omit<JSX.IntrinsicElements['div'], 'style'> & {
  gap?: number | string
  direction?: JSX.CSSProperties['flexDirection']
  style?: JSX.CSSProperties
}

export function Button({ action, label, icon, variant = 'default', children, ...props }: ButtonProps) {
  return (
    <button
      class="scope-button"
      data-variant={variant}
      data-action={action}
      title={label}
      aria-label={label}
      {...props}
    >
      {icon && (
        <svg
          aria-hidden="true"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          {icon.map(([tag, attrs], i) => {
            const Tag = tag as keyof SVGElementTagNameMap
            return <Tag key={i} {...attrs} />
          })}
        </svg>
      )}
      {children}
    </button>
  )
}

export function Stack({ gap = 12, direction = 'column', style, ...props }: StackProps) {
  return <div style={{ display: 'flex', flexDirection: direction, gap, ...style }} {...props} />
}

type LabelProps = { label?: ComponentChildren; inline?: boolean }
type Control<Element extends HTMLElement, Value> = LabelProps & {
  controlRef?: Ref<Element>
  onValueChange?: (value: Value) => void
  onInput?: JSX.InputEventHandler<Element>
}
type InputProps<Value> = Omit<
  JSX.IntrinsicElements['input'],
  'type' | 'ref' | 'value' | 'defaultValue'
> &
  Control<HTMLInputElement, Value>
export type FieldProps = InputProps<string> & {
  type?: JSX.IntrinsicElements['input']['type']
  value?: string
  defaultValue?: string
}
export type TextAreaProps = Omit<JSX.IntrinsicElements['textarea'], 'ref'> &
  Control<HTMLTextAreaElement, string>
export type NumberFieldProps = InputProps<number | null> & {
  value?: number | null
  defaultValue?: number
}
export type CheckboxProps = InputProps<boolean> & { value?: string }
export type RangeProps = Omit<InputProps<number>, 'min' | 'max' | 'step'> & {
  min?: number
  max?: number
  step?: number | 'any'
  value?: number
  defaultValue?: number
  formatValue?: (value: number) => string
}
export type ProgressProps = LabelProps & JSX.IntrinsicElements['progress']

// Keep the value contract independent of native events. Forward onInput for
// existing apps that also need the browser's event (e.g. text composition).
function inputHandler<Element extends HTMLElement, Value>(
  { onValueChange, onInput }: Control<Element, Value>,
  read: (control: Element) => Value,
): JSX.InputEventHandler<Element> {
  return (event) => {
    onValueChange?.(read(event.currentTarget))
    onInput?.(event)
  }
}

function Labeled({ label, inline, children }: LabelProps & { children: ComponentChildren }) {
  if (label == null) return children
  return (
    <label class={inline ? 'scope-field scope-inline' : 'scope-field'}>
      {label}
      {children}
    </label>
  )
}

export function Field({ label, inline, controlRef, onValueChange, onInput, ...props }: FieldProps) {
  return (
    <Labeled label={label} inline={inline}>
      <input
        {...props}
        ref={controlRef}
        onInput={inputHandler({ onValueChange, onInput }, (el) => el.value)}
      />
    </Labeled>
  )
}
export function TextArea({
  label,
  inline,
  controlRef,
  onValueChange,
  onInput,
  ...props
}: TextAreaProps) {
  return (
    <Labeled label={label} inline={inline}>
      <textarea
        {...props}
        ref={controlRef}
        onInput={inputHandler({ onValueChange, onInput }, (el) => el.value)}
      />
    </Labeled>
  )
}
export function ColorPicker(props: Omit<FieldProps, 'type'>) {
  return <Field {...props} type="color" />
}
export function NumberField({
  label,
  inline,
  controlRef,
  onValueChange,
  onInput,
  value,
  ...props
}: NumberFieldProps) {
  return (
    <Labeled label={label} inline={inline}>
      <input
        {...props}
        ref={controlRef}
        type="number"
        value={value === null ? '' : value}
        onInput={inputHandler({ onValueChange, onInput }, (el) =>
          Number.isFinite(el.valueAsNumber) ? el.valueAsNumber : null,
        )}
      />
    </Labeled>
  )
}

type OptionValue = string | number
type OptionItem<T extends OptionValue> = { value: T; label?: string; disabled?: boolean }
export type Option<T extends OptionValue = OptionValue> = T | OptionItem<T>
type Choices<T extends OptionValue> = LabelProps & {
  options: readonly Option<T>[]
  value?: T
  defaultValue?: T
  onValueChange?: (value: T) => void
}
export type SelectProps<T extends OptionValue = OptionValue> = Choices<T> &
  Omit<JSX.IntrinsicElements['select'], 'ref' | 'multiple' | 'value' | 'defaultValue'> &
  Control<HTMLSelectElement, T>
export type RadioGroupProps<T extends OptionValue = OptionValue> = Omit<Choices<T>, 'inline'> &
  JSX.IntrinsicElements['fieldset']

function option<T extends OptionValue>(item: Option<T>): OptionItem<T> {
  return typeof item === 'object' ? item : { value: item, label: String(item) }
}

export function Select<T extends OptionValue>({
  label,
  inline,
  options,
  controlRef,
  onValueChange,
  onInput,
  class: className,
  className: alias,
  ...props
}: SelectProps<T>) {
  const items = options.map(option)
  return (
    <Labeled label={label} inline={inline}>
      <select
        {...props}
        class={['scope-select', className || alias].filter(Boolean).join(' ')}
        ref={controlRef}
        onInput={(event) => {
          const selected = items[event.currentTarget.selectedIndex]
          if (selected) onValueChange?.(selected.value)
          onInput?.(event)
        }}
      >
        {items.map(({ label, value, disabled }) => (
          <option key={value} value={value} disabled={disabled}>
            {label ?? value}
          </option>
        ))}
      </select>
    </Labeled>
  )
}

export function Range({
  label,
  inline,
  value,
  defaultValue,
  min = 0,
  max = 100,
  formatValue,
  controlRef,
  onValueChange,
  onInput,
  step = 1,
  ...props
}: RangeProps) {
  const [local, setLocal] = useState(defaultValue)
  const requested = value ?? local ?? (min + max) / 2
  const [actual, setActual] = useState(requested)
  const input = useRef<HTMLInputElement>(null)
  const setInput = useCallback(
    (el: HTMLInputElement | null) => {
      input.current = el
      if (typeof controlRef === 'function') controlRef(el)
      else if (controlRef) controlRef.current = el
    },
    [controlRef],
  )
  // Read the browser's sanitized value so the text follows step rounding,
  // clamping and constraint updates without rounding decimal steps twice.
  useLayoutEffect(() => {
    if (input.current) setActual(input.current.valueAsNumber)
  }, [requested, min, max, step])
  const formatted = formatValue?.(actual)
  const change: JSX.InputEventHandler<HTMLInputElement> = (event) => {
    const next = event.currentTarget.valueAsNumber
    if (value === undefined) setLocal(next)
    onValueChange?.(next)
    onInput?.(event)
  }
  return (
    <Labeled label={label} inline={inline}>
      <span class="scope-range">
        <input
          {...props}
          ref={setInput}
          type="range"
          step={step}
          min={min}
          max={max}
          value={requested}
          aria-valuetext={formatted}
          onInput={change}
        />
        {formatted != null && <span aria-hidden="true">{formatted}</span>}
      </span>
    </Labeled>
  )
}

export function Checkbox({
  label,
  inline = true,
  controlRef,
  onValueChange,
  onInput,
  ...props
}: CheckboxProps) {
  return (
    <Labeled label={label} inline={inline}>
      <input
        {...props}
        ref={controlRef}
        type="checkbox"
        onInput={inputHandler({ onValueChange, onInput }, (el) => el.checked)}
      />
    </Labeled>
  )
}
export function Switch(props: CheckboxProps) {
  return <Checkbox {...props} role="switch" />
}

export function RadioGroup<T extends OptionValue>({
  label,
  options,
  value,
  defaultValue,
  name,
  onValueChange,
  ...props
}: RadioGroupProps<T>) {
  const id = useId()
  const [local, setLocal] = useState(defaultValue)
  return (
    <fieldset class="scope-radio" {...props}>
      <legend>{label}</legend>
      {options.map(option).map((item) => (
        <label key={item.value}>
          <input
            type="radio"
            name={name ?? id}
            disabled={item.disabled}
            value={item.value}
            checked={(value ?? local) === item.value}
            onInput={() => {
              if (value === undefined) setLocal(item.value)
              onValueChange?.(item.value)
            }}
          />
          {item.label ?? item.value}
        </label>
      ))}
    </fieldset>
  )
}

export function Progress({ label, inline, ...props }: ProgressProps) {
  return (
    <Labeled label={label} inline={inline}>
      <progress {...props} />
    </Labeled>
  )
}
