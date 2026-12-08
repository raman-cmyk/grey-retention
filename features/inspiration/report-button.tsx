'use client'

import { useActionState, useId } from 'react'
import { LoaderCircle } from 'lucide-react'
import type { ActionResult, ServerAction } from '@/components/gros/action'
import { buttonClasses } from '@/components/gros/button'
import { useHydrated } from '@/components/ui/use-hydrated'

/** Report feedback belongs to this brand, never the page's shared answer area. */
export function ReportButton({
  action,
  domain,
  name,
  hasReport
}: {
  action: ServerAction
  domain: string
  name: string
  hasReport: boolean
}) {
  const hydrated = useHydrated()
  const answerId = useId()
  const [state, dispatch, pending] = useActionState(
    async (previous: ActionResult, form: FormData): Promise<ActionResult> => {
      try {
        return await action(previous, form)
      } catch {
        return { error: 'The report could not be loaded. Try again.' }
      }
    },
    {}
  )
  const label = hasReport ? 'Update report' : 'Write report now'
  return (
    <form action={dispatch} aria-busy={pending} className="max-w-xs">
      <input type="hidden" name="domain" value={domain} />
      <input type="hidden" name="name" value={name} />
      <button
        type="submit"
        disabled={!hydrated || pending}
        aria-label={`${pending ? 'Writing report' : label}: ${name}`}
        aria-describedby={state.error && !pending ? answerId : undefined}
        className={`${buttonClasses('main', 'row')} min-w-40`}
      >
        {pending ? <LoaderCircle size={16} aria-hidden /> : null}
        {pending ? 'Writing report…' : label}
      </button>
      <p
        id={answerId}
        aria-live="polite"
        className={
          state.error && !pending
            ? 'type-caption mt-2 text-[var(--signal-ink)]'
            : 'sr-only'
        }
      >
        {pending ? '' : (state.error ?? state.message ?? '')}
      </p>
    </form>
  )
}
