import { Check } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * POP-001: the steps of a popup journey. `StepRail` is the short row at
 * the top of a screen (1 Pick a style · 2 Make it yours · 3 Go live); the
 * current step is marked and each state is said in words. `StepTitle` is
 * a card's heading inside such a journey: the step's number and its title
 * in plain words, with one line under it when the step needs explaining.
 */
export function StepRail({
  steps,
  current
}: {
  steps: readonly string[]
  /** The index of the step the screen is on. */
  current: number
}) {
  return (
    <ol
      aria-label="Steps"
      className="flex flex-wrap items-center gap-x-[var(--space-6)] gap-y-[var(--space-2)] px-[var(--space-2)]"
    >
      {steps.map((name, i) => {
        const state = i < current ? 'done' : i === current ? 'now' : 'todo'
        return (
          <li
            key={name}
            aria-current={state === 'now' ? 'step' : undefined}
            className="flex items-center gap-[var(--space-3)]"
          >
            <StepMark n={i + 1} state={state} />
            <span
              className={cn(
                state === 'now' ? 'type-body-strong' : 'type-body',
                state === 'todo' && 'text-[var(--stone)]'
              )}
            >
              {name}
            </span>
            <span className="sr-only">
              {state === 'done' ? ', done' : state === 'now' ? ', now' : ''}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

function StepMark({ n, state }: { n: number; state: 'done' | 'now' | 'todo' }) {
  return (
    <span
      aria-hidden
      className={cn(
        'gros-step-circle gros-mark flex shrink-0 items-center justify-center rounded-[var(--radius-pill)]',
        state === 'now' && 'bg-[var(--forest)] text-[var(--white)]',
        state === 'done' && 'bg-[var(--lime)] text-[var(--forest)]',
        state === 'todo' && 'gros-step-circle-todo text-[var(--forest)]'
      )}
    >
      {state === 'done' ? <Check size={16} strokeWidth={2} /> : n}
    </span>
  )
}

export function StepTitle({
  n,
  title,
  lead,
  end
}: {
  n: number
  title: string
  /** One line under the title, only when the step needs it. */
  lead?: ReactNode
  /** One quiet action beside the title. */
  end?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-[var(--space-4)]">
      <div className="flex min-w-0 items-start gap-[var(--space-4)]">
        <StepMark n={n} state="now" />
        <div className="flex min-w-0 flex-col gap-[var(--space-1)]">
          <h2 className="type-heading">{title}</h2>
          {lead ? (
            <p className="type-body text-[var(--stone)]">{lead}</p>
          ) : null}
        </div>
      </div>
      {end}
    </div>
  )
}
