'use client'

import { useOptimistic, useState, useTransition } from 'react'
import { useHydrated } from '@/components/ui/use-hydrated'
import { cn } from '@/lib/utils'
import { saveTone } from './actions'
import { toneScales, toneSteps, type Tone, type ToneKey } from './tone'

/**
 * Three sliders of five steps. A step is saved as he picks it; picking it
 * again takes it back. Staff see where they stand.
 */
export function ToneSliders({ tone, owner }: { tone: Tone; owner: boolean }) {
  const [shown, pick] = useOptimistic(
    tone,
    (now, change: { key: ToneKey; value: number | null }) => ({
      ...now,
      [change.key]: change.value
    })
  )
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const hydrated = useHydrated()
  const change = (key: ToneKey, value: number | null) =>
    start(async () => {
      pick({ key, value })
      const answer = await saveTone(key, value).catch(() => ({
        error: 'The tone was not saved. Try again.'
      }))
      setError(answer.error ?? '')
    })
  return (
    <div className="flex flex-col gap-[var(--space-4)]" aria-busy={pending}>
      {toneScales.map(({ key, label, low, high }) => (
        <div
          key={key}
          role="group"
          aria-label={label}
          className="grid max-w-[720px] grid-cols-[84px_minmax(0,1fr)_84px] items-center gap-[var(--space-5)]"
        >
          <span className="type-body-strong">{low}</span>
          <div className="flex h-[var(--control-sm)] items-center justify-between rounded-[var(--radius-pill)] bg-[var(--mist)] px-[var(--space-1)]">
            {toneSteps.map((step) => {
              const on = shown[key] === step
              return (
                <button
                  key={step}
                  type="button"
                  aria-pressed={on}
                  aria-label={`${label} ${step} of 5`}
                  disabled={!owner || !hydrated}
                  onClick={() => change(key, on ? null : step)}
                  className="flex size-[var(--control-sm)] items-center justify-center rounded-full enabled:cursor-pointer"
                >
                  <span
                    aria-hidden
                    className={cn(
                      'rounded-full',
                      on
                        ? 'size-6 bg-[var(--forest)]'
                        : 'size-[10px] bg-[var(--stone)] opacity-40'
                    )}
                  />
                </button>
              )
            })}
          </div>
          <span className="type-body-strong text-right">{high}</span>
        </div>
      ))}
      <p
        role="alert"
        className="type-caption text-[var(--signal-ink)] empty:hidden"
      >
        {pending ? '' : error}
      </p>
    </div>
  )
}
