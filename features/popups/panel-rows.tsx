'use client'

import {
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes
} from 'react'
import { ChevronDown } from 'lucide-react'
import { settledNumber, typedNumber, type NumberLimits } from './number-rule'
import styles from './panel-rows.module.css'

/**
 * POP-EDIT-001: the Offer and Rules parts are short groups of rows: a name
 * on the left, its value on one line beside it. What is wrong with a value
 * is said in its own row.
 */

export function RowGroup({
  title,
  action,
  children,
  field
}: {
  title: string
  /** A small choice beside the title. */
  action?: ReactNode
  children: ReactNode
  /** What Fix calls this group. */
  field?: string
}) {
  const id = useId()
  return (
    <section
      className={styles.group}
      aria-labelledby={id}
      data-popup-field={field}
    >
      <div className={styles.head}>
        <h3 id={id}>{title}</h3>
        {action}
      </div>
      <div className={styles.rows}>{children}</div>
    </section>
  )
}

/** One line in signal ink, read out as it appears. */
export function RowProblem({
  id,
  children
}: {
  id?: string
  children?: ReactNode
}) {
  return children ? (
    <p id={id} role="alert" className={styles.problem}>
      {children}
    </p>
  ) : null
}

type Named = {
  label: string
  /** The full name for screen readers, when the short one needs its group. */
  spoken?: string
  problem?: ReactNode
  /** What Fix calls this row. */
  field?: string
}

export function SelectRow({
  label,
  spoken,
  problem,
  field,
  children,
  ...rest
}: Named & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId()
  return (
    <div className={styles.row} data-popup-field={field}>
      <label htmlFor={id}>{label}</label>
      <span className={styles.select}>
        <select
          {...rest}
          id={id}
          aria-label={spoken}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? `${id}-problem` : undefined}
        >
          {children}
        </select>
        <ChevronDown size={16} aria-hidden="true" />
      </span>
      <RowProblem id={`${id}-problem`}>{problem}</RowProblem>
    </div>
  )
}

export function TickRow({
  label,
  checked,
  disabled,
  onChange,
  field
}: Named & {
  checked: boolean
  disabled: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <label className={styles.tick} data-popup-field={field}>
      {label}
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  )
}

/** While he is typing a new value, only what was already wrong stays said. */
function useSaidProblem(problem: ReactNode) {
  const [quiet, setQuiet] = useState(false)
  return {
    said: quiet ? null : problem,
    onFocus: () => setQuiet(!problem),
    onBlur: () => setQuiet(false)
  }
}

export function TextRow({
  label,
  spoken,
  problem,
  field,
  source,
  settle,
  onText,
  ...rest
}: Named &
  Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
    value: string
    onText: (text: string) => void
    /** Where the words came from, for screen readers. */
    source?: string
    /** Puts a value right when he leaves the field. */
    settle?: (text: string) => string
  }) {
  const id = useId()
  const { said, onFocus, onBlur } = useSaidProblem(problem)
  return (
    <div className={styles.row} data-popup-field={field}>
      <label htmlFor={id}>{label}</label>
      <input
        {...rest}
        id={id}
        aria-label={spoken}
        aria-invalid={said ? true : undefined}
        aria-describedby={
          [said && `${id}-problem`, source && `${id}-source`]
            .filter(Boolean)
            .join(' ') || undefined
        }
        onFocus={(e) => {
          onFocus()
          rest.onFocus?.(e)
        }}
        onBlur={(e) => {
          onBlur()
          const next = settle?.(e.target.value) ?? e.target.value
          if (next !== e.target.value) onText(next)
        }}
        onChange={(e) => onText(e.target.value)}
      />
      {source ? (
        <span id={`${id}-source`} className="sr-only">
          {source}
        </span>
      ) : null}
      <RowProblem id={`${id}-problem`}>{said}</RowProblem>
    </div>
  )
}

/** Longer words, or one address per line: the name sits above them. */
export function AreaRow({
  label,
  spoken,
  problem,
  field,
  source,
  settle,
  onText,
  ...rest
}: Named &
  Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> & {
    value: string
    onText: (text: string) => void
    source?: string
    settle?: (text: string) => string
  }) {
  const id = useId()
  const { said, onFocus, onBlur } = useSaidProblem(problem)
  return (
    <div className={styles.area} data-popup-field={field}>
      {label ? <label htmlFor={id}>{label}</label> : null}
      <textarea
        rows={2}
        {...rest}
        id={id}
        aria-label={spoken}
        aria-invalid={said ? true : undefined}
        aria-describedby={
          [said && `${id}-problem`, source && `${id}-source`]
            .filter(Boolean)
            .join(' ') || undefined
        }
        onFocus={(e) => {
          onFocus()
          rest.onFocus?.(e)
        }}
        onBlur={(e) => {
          onBlur()
          const next = settle?.(e.target.value) ?? e.target.value
          if (next !== e.target.value) onText(next)
        }}
        onChange={(e) => onText(e.target.value)}
      />
      {source ? (
        <span id={`${id}-source`} className="sr-only">
          {source}
        </span>
      ) : null}
      <RowProblem id={`${id}-problem`}>{said}</RowProblem>
    </div>
  )
}

/**
 * A number he can empty and type again. Only a whole number inside the
 * limits is kept; leaving the field always leaves a good one in it.
 */
export function NumberRow({
  label,
  spoken,
  unit,
  value,
  limits,
  disabled,
  onNumber
}: Named & {
  unit: string
  value: number
  limits: NumberLimits
  disabled: boolean
  onNumber: (n: number) => void
}) {
  const id = useId()
  const [text, setText] = useState<string | null>(null)
  const problem = text === null ? null : typedNumber(text, limits).problem
  return (
    <div className={styles.row}>
      <label htmlFor={id}>{label}</label>
      <span className={styles.number}>
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={limits.min}
          max={limits.max}
          aria-label={spoken}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? `${id}-problem` : undefined}
          value={text ?? value}
          disabled={disabled}
          // Scrolling the column never changes the number under the mouse.
          onWheel={(e) => e.currentTarget.blur()}
          onChange={(e) => {
            setText(e.target.value)
            const typed = typedNumber(e.target.value, limits)
            if (typed.value !== null) onNumber(typed.value)
          }}
          onBlur={() => {
            if (text === null) return
            const settled = settledNumber(text, value, limits)
            if (settled !== value) onNumber(settled)
            setText(null)
          }}
        />
        <span aria-hidden="true">{unit}</span>
      </span>
      <RowProblem id={`${id}-problem`}>{problem}</RowProblem>
    </div>
  )
}
