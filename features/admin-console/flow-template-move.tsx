'use client'

import { usePressed } from '@/components/ui/use-pressed'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { useActionState } from 'react'
import type { ActionResult } from '@/components/gros/action'
import { useHydrated } from '@/components/ui/use-hydrated'
import { moveFlowTemplate } from './flow-template-actions'

/** Moves one template a place to the left or right in its menu. */
export function MoveTemplate({
  id,
  name,
  first,
  last
}: {
  id: string
  name: string
  first: boolean
  last: boolean
}) {
  const [state, dispatch, pending] = useActionState<ActionResult, FormData>(
    moveFlowTemplate,
    {}
  )
  const ready = useHydrated()
  const working = usePressed(pending)
  return (
    <form action={dispatch} aria-busy={pending} className="flex gap-1">
      <input type="hidden" name="key" value={id} />
      {(
        [
          ['earlier', 'left', first, ArrowLeft],
          ['later', 'right', last, ArrowRight]
        ] as const
      ).map(([way, side, end, Icon]) => (
        <button
          key={way}
          type="submit"
          name="way"
          value={way}
          disabled={end || pending || !ready}
          {...working(way)}
          aria-label={`Move ${side}: ${name}`}
          title={`Move ${side}`}
          className="flex h-[44px] w-[44px] cursor-pointer items-center justify-center rounded-[var(--radius-pill)] text-[var(--forest)] hover:bg-[var(--white)] disabled:cursor-default disabled:opacity-30"
        >
          <Icon aria-hidden size={20} strokeWidth={2} />
        </button>
      ))}
      {state.error ? (
        <p role="alert" className="type-caption text-[var(--signal-ink)]">
          {state.error}
        </p>
      ) : null}
    </form>
  )
}
