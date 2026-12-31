'use client'

import { useState } from 'react'
import { Check, Sparkles } from 'lucide-react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { addDiscountCode, makeDiscountCode } from '@/features/offers/actions'
import { PlanChoice } from './month-choice'
import type { MonthOffer } from './month-offer'
import { setupCall } from './setup-client'

export type AddedOffer = MonthOffer & { id: string; on: boolean }
export type SavedOffer = {
  code: string
  percent: number
  expiresAt: string | null
}

const codeForm = (
  offer: Pick<MonthOffer, 'percent' | 'lastDay'>,
  code: string
) => {
  const form = new FormData()
  form.set('code', code)
  form.set('percent', String(offer.percent))
  if (offer.lastDay) form.set('expires', offer.lastDay)
  return form
}
const fixes = {
  limits: {
    href: '/brand/offers',
    label: 'Change your max discount'
  },
  connect: {
    href: '/settings?section=connections',
    label: 'Connect Shopify to test codes'
  }
} as const

/**
 * CAMP-MONTH-001: offers are explained in plain words, read by GROS and
 * tested right here. Nothing here opens a chat.
 */
export function MonthOffers({
  saved,
  picked,
  pick,
  added,
  change,
  words,
  setWords,
  from,
  to,
  ai
}: {
  saved: SavedOffer[]
  picked: string[]
  pick: (code: string, on: boolean) => void
  added: AddedOffer[]
  change: (update: (now: AddedOffer[]) => AddedOffer[]) => void
  words: string
  setWords: (words: string) => void
  from: string
  to: string
  /** Only the owner's words are read and tested. */
  ai: boolean
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const said = words.trim()
  const put = (offer: MonthOffer) => {
    const id = crypto.randomUUID()
    change((now) => [
      ...now.filter(
        (o) =>
          !(o.label === offer.label && (o.code ?? '') === (offer.code ?? ''))
      ),
      { ...offer, id, on: offer.state !== 'blocked' }
    ])
  }

  async function add() {
    if (busy || said.length < 2) return
    setError('')
    if (!ai) {
      put({
        label: said,
        percent: null,
        code: null,
        firstDay: null,
        lastDay: null,
        state: 'untested',
        note: 'Only the workspace owner can test offers.'
      })
      setWords('')
      return
    }
    setBusy('add')
    try {
      let { offer } = await setupCall<{ offer: MonthOffer }>({
        op: 'monthOffer',
        words: said,
        from,
        to
      })
      const listed = saved.find(
        (s) => s.code === offer.code && s.percent === offer.percent
      )
      if (offer.save && offer.code) {
        // In his list, or no email of the plan could carry it.
        const kept = await addDiscountCode({}, codeForm(offer, offer.code))
        if (kept.error) offer = { ...offer, state: 'blocked', note: kept.error }
      }
      // One of the offers above: that one is ticked, with its own days.
      if (listed && offer.state === 'works') pick(listed.code, true)
      else put(offer)
      setWords('')
    } catch (e) {
      setError(
        e instanceof TypeError || !(e instanceof Error)
          ? 'The connection was interrupted. Try again.'
          : e.message
      )
    } finally {
      setBusy(null)
    }
  }

  async function make(offer: AddedOffer) {
    if (busy || !offer.newCode) return
    setBusy(offer.id)
    const code = offer.newCode
    const patch = (more: Partial<AddedOffer>) =>
      change((now) =>
        now.map((o) => (o.id === offer.id ? { ...o, ...more } : o))
      )
    try {
      const made = await makeDiscountCode({}, codeForm(offer, code))
      if (made.error) patch({ note: made.error })
      else
        patch({
          code,
          state: 'works',
          on: true,
          fix: undefined,
          note: made.message ?? `${code} works in your store now.`
        })
    } catch {
      patch({
        note: 'GROS could not finish this. Press again: a code is never made twice.'
      })
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      {saved.length ? (
        <div className="month-choices">
          {saved.map((offer) => (
            <PlanChoice
              key={offer.code}
              label={offer.percent + '% off'}
              detail={offer.code}
              on={picked.includes(offer.code)}
              change={(on) => pick(offer.code, on)}
            />
          ))}
        </div>
      ) : null}
      {added.length ? (
        <ul className="month-offers" aria-label="Offers you explained">
          {added.map((offer) => {
            const fix =
              offer.fix === 'limits' || offer.fix === 'connect'
                ? fixes[offer.fix]
                : null
            return (
              <li key={offer.id} data-state={offer.state}>
                <PlanChoice
                  label={offer.label}
                  detail={offer.code ?? undefined}
                  on={offer.on}
                  disabled={offer.state === 'blocked'}
                  change={(on) =>
                    change((now) =>
                      now.map((o) => (o.id === offer.id ? { ...o, on } : o))
                    )
                  }
                />
                <p role={offer.state === 'blocked' ? 'alert' : 'status'}>
                  {offer.state === 'works' ? (
                    <Check size={16} strokeWidth={3} aria-hidden="true" />
                  ) : null}
                  <span>
                    {offer.note}
                    {fix ? (
                      <>
                        {' '}
                        <Link href={fix.href} target="_blank">
                          {fix.label}
                        </Link>
                      </>
                    ) : null}
                  </span>
                </p>
                {offer.fix === 'make' && offer.newCode ? (
                  <button
                    type="button"
                    className="campaign-text-button"
                    aria-busy={busy === offer.id}
                    disabled={!!busy}
                    onClick={() => void make(offer)}
                  >
                    Make {offer.newCode} in Shopify
                  </button>
                ) : null}
                <button
                  type="button"
                  className="month-remove"
                  aria-label={'Remove ' + offer.label}
                  onClick={() =>
                    change((now) => now.filter((o) => o.id !== offer.id))
                  }
                >
                  Remove
                </button>
              </li>
            )
          })}
        </ul>
      ) : null}
      <div className="month-add month-explain">
        <Sparkles size={18} aria-hidden="true" />
        <input
          aria-label="Add an offer by explaining it in plain words"
          placeholder="Add an offer by explaining it in plain words"
          maxLength={250}
          value={words}
          disabled={busy === 'add'}
          onChange={(event) => {
            setWords(event.target.value)
            setError('')
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            event.preventDefault()
            void add()
          }}
        />
        <button
          type="button"
          aria-label="Add offer"
          aria-busy={busy === 'add'}
          disabled={!!busy || said.length < 2}
          onClick={() => void add()}
        >
          Add
        </button>
      </div>
      {error ? (
        <p role="alert" className="month-error">
          {error}
        </p>
      ) : !added.length ? (
        <p className="month-hint">
          For example: 20% off with JAN20 until Jan 10
        </p>
      ) : null}
    </>
  )
}
