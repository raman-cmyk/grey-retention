import type { ReactNode } from 'react'

/** A labelled choice list for the Brand page's forms (BDI-002, BDI-003). */

const controlClass =
  'type-body w-full rounded-[var(--radius-md)] border-2 border-transparent bg-[var(--mist)] px-[var(--space-4)] text-[var(--ink)] focus:border-[var(--forest)] focus:bg-[var(--white)] focus:outline-none min-h-[var(--control-lg)]'

export function Select({
  id,
  label,
  name,
  defaultValue,
  children
}: {
  id: string
  label: string
  name: string
  defaultValue?: string
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-[var(--space-2)]">
      <label htmlFor={id} className="gros-field-label text-[var(--ink)]">
        {label}
      </label>
      <select
        id={id}
        name={name}
        defaultValue={defaultValue}
        className={controlClass}
      >
        {children}
      </select>
    </div>
  )
}
