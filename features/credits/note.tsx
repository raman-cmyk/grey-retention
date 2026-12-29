'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { z } from 'zod'
import { creditWords, usualCredits } from './summary'

const answer = z.object({
  leftMicro: z.number().nullable(),
  usual: z.object({ email: z.number().optional(), plan: z.number().optional() })
})
type Answer = z.infer<typeof answer>

/** "Usually about 60 credits for 3 emails. You have 194 credits." */
export function creditNoteWords(
  { leftMicro, usual }: Answer,
  { emails = 0, plans = 0 }: { emails?: number; plans?: number }
) {
  if (leftMicro === null || (!emails && !plans)) return null
  const have = `You have ${creditWords(leftMicro)}`
  const each = emails ? usual.email : usual.plan
  // Too little past work to say: never a guess.
  if (!each) return { text: `${have}.`, short: false }
  const need = each * (emails || plans)
  const about = usualCredits(need)
  return {
    text: `Usually about ${about} ${about === '1' ? 'credit' : 'credits'}${emails > 1 ? ` for ${emails} emails` : ''}. ${have}.`,
    short: leftMicro < need
  }
}

/**
 * CREDITS-002: beside a button that starts AI work, what such work usually
 * took this store and what is left. Not a price: the credits follow what the
 * AI really uses. `children` stay when there is nothing to say (staff, or
 * credits that could not be read).
 */
export function CreditNote({
  emails,
  plans,
  className,
  children = null
}: {
  emails?: number
  plans?: number
  className?: string
  children?: ReactNode
}) {
  const [read, setRead] = useState<Answer | null>(null)
  useEffect(() => {
    const stop = new AbortController()
    fetch('/api/v1/credit-use', { signal: stop.signal, cache: 'no-store' })
      .then(async (response) => {
        const parsed = answer.safeParse(await response.json())
        if (response.ok && parsed.success) setRead(parsed.data)
      })
      .catch(() => {})
    return () => stop.abort()
  }, [])
  const words = read && creditNoteWords(read, { emails, plans })
  if (!words) return children
  return (
    <span className={className}>
      {words.text}
      {words.short ? (
        <>
          {' '}
          <a className="underline" href="/settings/credits">
            See credits
          </a>
        </>
      ) : null}
    </span>
  )
}
