'use client'

import {
  useId,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes
} from 'react'
import { cn } from '@/lib/utils'

/** POP-001: the popup editors' text areas and pickers, in GROS's field style. */

export function TextArea({
  label,
  hint,
  srHint,
  mono = false,
  className,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: string
  /** One line under the label. */
  hint?: string
  /** A description for screen readers only (where a value came from). */
  srHint?: string
  /** Code (HTML, CSS): a monospace face. */
  mono?: boolean
}) {
  const id = useId()
  return (
    <div className={cn('flex flex-col gap-[var(--space-2)]', className)}>
      <label
        htmlFor={rest.id ?? id}
        className="gros-field-label text-[var(--ink)]"
      >
        {label}
      </label>
      {hint || srHint ? (
        <p
          id={`${rest.id ?? id}-hint`}
          className={hint ? 'type-caption text-[var(--stone)]' : 'sr-only'}
        >
          {hint ?? srHint}
        </p>
      ) : null}
      <textarea
        id={rest.id ?? id}
        aria-describedby={hint || srHint ? `${rest.id ?? id}-hint` : undefined}
        {...rest}
        className={cn(
          'w-full rounded-[var(--radius-md)] border-2 border-transparent bg-[var(--mist)] p-[var(--space-4)] text-[var(--ink)] focus:border-[var(--forest)] focus:bg-[var(--white)] focus:outline-none',
          mono
            ? 'font-mono text-[14px] leading-[1.45]'
            : 'text-[16px] leading-[1.45]'
        )}
      />
    </div>
  )
}

export function Select({
  label,
  hint,
  children,
  className,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & {
  label: string
  hint?: string
  children: ReactNode
}) {
  const id = useId()
  return (
    <div className={cn('flex flex-col gap-[var(--space-2)]', className)}>
      <label
        htmlFor={rest.id ?? id}
        className="gros-field-label text-[var(--ink)]"
      >
        {label}
      </label>
      <select
        id={rest.id ?? id}
        {...rest}
        className="h-[var(--control-md)] w-full rounded-[var(--radius-md)] border-2 border-transparent bg-[var(--mist)] px-[var(--space-4)] text-[16px] text-[var(--ink)] focus:border-[var(--forest)] focus:outline-none"
      >
        {children}
      </select>
      {hint ? <p className="type-caption text-[var(--stone)]">{hint}</p> : null}
    </div>
  )
}

/** One line saying what an action did, read out when it changes. */
export function Answer({
  error,
  message
}: {
  error?: string | null
  message?: string | null
}) {
  return (
    <p
      role={error ? 'alert' : 'status'}
      className={cn(
        'type-caption empty:hidden',
        error ? 'text-[var(--signal-ink)]' : 'text-[var(--forest)]'
      )}
    >
      {error ?? message ?? ''}
    </p>
  )
}
