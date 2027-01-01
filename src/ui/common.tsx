import type { ComponentChildren } from 'preact'
import { useEffect, useRef } from 'preact/hooks'
import { Icon, type IconName } from './icons'
import { categories, names, type Category } from '../world'

export function IconButton({
  name,
  title,
  click,
  active,
  disabled,
}: {
  name: IconName
  title: string
  click: () => void
  active?: boolean
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      class="icon"
      title={title}
      aria-label={title}
      disabled={disabled}
      aria-pressed={active}
      onClick={click}
    >
      <Icon name={name} filled={name === 'pin' && active} />
    </button>
  )
}
export function Disclosure({
  title,
  note,
  icon,
  reveal,
  children,
}: {
  title: string
  note?: string
  icon: IconName
  reveal?: boolean
  children: ComponentChildren
}) {
  const details = useRef<HTMLDetailsElement>(null)
  // Reveal a missing setting, but never collapse the section while the user is correcting it.
  useEffect(() => {
    if (reveal && details.current) details.current.open = true
  }, [reveal])
  return (
    <details class="box disclosure" ref={details}>
      <summary class="row">
        <Icon name={icon} />
        <span class="grow">
          <span class="disclosure-title">{title}</span>
          {note && (
            <span class="hint disclosure-note" title={note}>
              {note}
            </span>
          )}
        </span>
        <Icon name="right" size={16} />
      </summary>
      <div class="stack disclosure-body">{children}</div>
    </details>
  )
}
export function Toggle({
  checked,
  label,
  change,
  disabled,
}: {
  checked: boolean
  label: string
  change: (next: boolean) => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      class="toggle"
      aria-label={label}
      title={label}
      disabled={disabled}
      role="switch"
      aria-checked={checked}
      onClick={() => change(!checked)}
    >
      <span />
    </button>
  )
}
export function Row({
  title,
  description,
  checked,
  change,
}: {
  title: string
  description?: ComponentChildren
  checked: boolean
  change: (v: boolean) => void
}) {
  return (
    <div class="row setting">
      <div class="grow">
        <b>{title}</b>
        {description && <p class="hint">{description}</p>}
      </div>
      <Toggle checked={checked} label={title} change={change} />
    </div>
  )
}
export function Categories({ selected, pick }: { selected: Category[]; pick: (c: Category) => void }) {
  return (
    <div class="options" role="group" aria-label="Entry categories" aria-invalid={selected.length === 0}>
      {categories.map((c) => (
        <button type="button" class={c} aria-pressed={selected.includes(c)} onClick={() => pick(c)}>
          <Icon name={c} />
          {names[c]}
        </button>
      ))}
    </div>
  )
}
export function Stepper({
  value,
  set,
  max,
  label,
}: {
  value: number
  set: (n: number) => void
  max: number
  label: string
}) {
  return (
    <div class="row">
      <b class="grow">{label}</b>
      <div class="stepper">
        <button
          type="button"
          aria-label={`Decrease ${label}`}
          disabled={value <= 1}
          onClick={() => set(value - 1)}
        >
          −
        </button>
        <output>{value}</output>
        <button
          type="button"
          aria-label={`Increase ${label}`}
          disabled={value >= max}
          onClick={() => set(value + 1)}
        >
          +
        </button>
      </div>
    </div>
  )
}
