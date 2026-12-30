'use client'

import { usePressed } from '@/components/ui/use-pressed'
import type { Route } from 'next'
import { useState } from 'react'
import { Button } from '@/components/gros/button'
import { NavigationLink } from '@/components/gros/navigation-link'
import { answerRuleOffer } from './actions'
import type { RuleAnswer, RuleOffer } from './words'

/** His answers while the page is open; only written after a click. */
const given = new Map<string, RuleAnswer>()

/**
 * BRAND-RULES-001: a rule GROS offers under its answer. Nothing is kept
 * before the owner says yes. `answered` is what he said to it before.
 */
export function RuleOfferCard({
  offer,
  answered
}: {
  offer: RuleOffer
  answered?: RuleAnswer
}) {
  const [mine, setMine] = useState<RuleAnswer | null>(
    () => given.get(offer.id) ?? null
  )
  const [busy, setBusy] = useState(false)
  const working = usePressed(busy)
  const [error, setError] = useState<string | null>(null)
  const answer = mine ?? answered ?? null
  const say = async (keep: boolean) => {
    setBusy(true)
    setError(null)
    const result = await answerRuleOffer(offer, keep).catch(() => ({
      error: 'That could not be saved. Try again.'
    }))
    setBusy(false)
    if (result.error) return setError(result.error)
    const said = keep ? 'kept' : 'no'
    given.set(offer.id, said)
    setMine(said)
  }
  return (
    <section
      aria-label="Save as a rule"
      aria-busy={busy}
      className="flex w-full max-w-[520px] flex-col gap-[var(--space-3)] self-start rounded-[var(--radius-md)] border border-[var(--line)] bg-[var(--white)] p-[var(--space-5)] text-[var(--ink)]"
    >
      <p className="type-caption text-[var(--stone)]">
        {answer === 'kept' ? 'Rule for every email' : 'A rule for every email?'}
      </p>
      <p className="type-body-strong break-words">{offer.rule}</p>
      {answer ? (
        <p role="status" className="type-caption">
          {answer === 'kept' ? (
            <>
              Saved in{' '}
              <NavigationLink
                href={'/brand/rules' as Route}
                className="underline"
              >
                Do’s and don’ts
              </NavigationLink>
            </>
          ) : (
            'Only this time.'
          )}
        </p>
      ) : (
        <div className="flex flex-wrap gap-[var(--space-2)]">
          <Button
            label="Save as a rule"
            size="row"
            {...working('save')}
            disabled={busy}
            onClick={() => void say(true)}
          />
          <Button
            label="Only this time"
            {...working('once')}
            kind="quiet"
            disabled={busy}
            onClick={() => void say(false)}
          />
        </div>
      )}
      {error ? (
        <p role="alert" className="type-caption text-[var(--signal-ink)]">
          {error}
        </p>
      ) : null}
    </section>
  )
}
