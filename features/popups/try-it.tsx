'use client'

import { Check } from 'lucide-react'
import { useCallback, useState } from 'react'
import { cn } from '@/lib/utils'
import { Select } from './controls'
import {
  PreviewFrame,
  type FrameEventData,
  type FrameEventType,
  type SimulatedResult
} from './preview-frame'

/**
 * POP-001 "Try it as a visitor": the same sandboxed preview with a
 * checklist beside it that fills in from the popup's own messages, so an
 * admin can walk the whole journey (open, play, sign up, success, close)
 * and see each step confirmed. The sign-up answer is simulated here: the
 * admin picks which of the three real answers the frame gets.
 */

type StepKey = 'opened' | 'played' | 'sent' | 'success' | 'closed'
type Steps = Record<StepKey, boolean>

const fresh: Steps = {
  opened: false,
  played: false,
  sent: false,
  success: false,
  closed: false
}

export const simulatedResults: { value: SimulatedResult; label: string }[] = [
  { value: 'received', label: 'Sign-up received (the normal case)' },
  { value: 'duplicate', label: 'Already signed up before' },
  { value: 'error', label: 'Server error (the visitor is asked to retry)' }
]

/** The checklist after one frame message; pure, so it is easy to test. */
export function advance(
  steps: Steps,
  type: FrameEventType,
  data: FrameEventData
): Steps {
  switch (type) {
    case 'ready':
      return { ...fresh, opened: true }
    case 'step':
      if (data.step === 'signup') return { ...steps, played: true }
      if (data.step === 'success') return { ...steps, success: true }
      return steps
    case 'submit':
      return data.email ? { ...steps, sent: true } : steps
    case 'close':
      return { ...steps, closed: true }
    default:
      return steps
  }
}

export function TryIt({
  document,
  code,
  hasGame
}: {
  document: string
  code: string | null
  /** Whether the layout plays a game before the sign-up form. */
  hasGame: boolean
}) {
  const [steps, setSteps] = useState<Steps>(fresh)
  const [simulate, setSimulate] = useState<SimulatedResult>('received')
  const onEvent = useCallback(
    (type: FrameEventType, data: FrameEventData) =>
      setSteps((s) => advance(s, type, data)),
    []
  )
  const items: { key: StepKey; label: string }[] = [
    { key: 'opened', label: 'Popup opened' },
    {
      key: 'played',
      label: hasGame ? 'Game played' : 'Sign-up form shown'
    },
    { key: 'sent', label: 'Sign-up sent' },
    {
      key: 'success',
      label:
        simulate === 'error'
          ? 'Success shown (not expected: the server error is simulated)'
          : 'Success shown'
    },
    { key: 'closed', label: 'Closed' }
  ]
  const done = items.filter((i) => steps[i.key]).length

  return (
    <div className="grid grid-cols-1 gap-[var(--space-5)] xl:grid-cols-[1fr_280px]">
      <PreviewFrame
        document={document}
        code={code}
        title="Try the popup as a visitor"
        onEvent={onEvent}
        simulate={simulate}
      />
      <div className="flex flex-col gap-[var(--space-4)]">
        <Select
          label="Simulate the sign-up answer"
          hint="Nothing is sent. The popup gets the answer you choose here."
          value={simulate}
          aria-label="Simulate the sign-up answer"
          onChange={(e) => setSimulate(e.target.value as SimulatedResult)}
        >
          {simulatedResults.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </Select>
        <div>
          <h3 className="type-heading">Visitor journey</h3>
          <p
            className="type-caption mt-[var(--space-1)] text-[var(--stone)]"
            aria-live="polite"
          >
            {done} of {items.length} steps seen
          </p>
          <ol
            className="mt-[var(--space-3)] flex flex-col gap-[var(--space-2)]"
            aria-label="Visitor journey checklist"
          >
            {items.map((i) => (
              <li
                key={i.key}
                className="type-body flex items-center gap-[var(--space-3)]"
              >
                <span
                  aria-hidden
                  className={cn(
                    'flex size-[24px] shrink-0 items-center justify-center rounded-[var(--radius-pill)]',
                    steps[i.key]
                      ? 'bg-[var(--lime)] text-[var(--forest)]'
                      : 'bg-[var(--mist)] text-[var(--stone)]'
                  )}
                >
                  {steps[i.key] ? <Check size={16} strokeWidth={2} /> : null}
                </span>
                <span>
                  {i.label}
                  <span className="sr-only">
                    {steps[i.key] ? ': done' : ': not yet'}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  )
}
