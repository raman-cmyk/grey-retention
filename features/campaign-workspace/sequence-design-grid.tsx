'use client'
import { useRef, useState } from 'react'
import {
  EmailThumb,
  type EmailPicture
} from '@/features/admin-email-catalog/email-picture'
import type { CampaignDesign } from './design-model'
import { searchLikeDesigns } from './design-search'
import { CampaignPreview } from './preview'

export type SequenceDesign = Pick<
  CampaignDesign,
  'id' | 'subject' | 'source' | 'html'
> & {
  /** An email of his design pack is shown as its own picture. */
  picture: EmailPicture | null
}

/** CAMP-SEQ-PLAN-001: every design one email can follow, with a search. */
export function SequenceDesignGrid({
  label,
  designs,
  loading,
  chosen,
  choose
}: {
  label: string
  designs: SequenceDesign[]
  loading: boolean
  chosen?: string
  choose: (design: CampaignDesign | SequenceDesign) => void
}) {
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<{
    items: CampaignDesign[]
    error: string | null
  } | null>(null)
  const [busy, setBusy] = useState(false)
  const latest = useRef(0)
  async function search() {
    const words = query.trim()
    const request = ++latest.current
    if (!words) {
      setResult(null)
      setBusy(false)
      return
    }
    setBusy(true)
    const next = await searchLikeDesigns(words).catch(() => ({
      items: [],
      error: 'Could not search designs. Try again.'
    }))
    if (request !== latest.current) return
    setResult(next)
    setBusy(false)
  }
  const shown: (CampaignDesign | SequenceDesign)[] = result
    ? // Only what he searched for, not what fills a thin list.
      result.items.filter((d) => !d.otherHoliday)
    : designs
  const waiting = busy || (loading && !result)
  return (
    <>
      <form
        role="search"
        className="sequence-design-search"
        onSubmit={(event) => {
          event.preventDefault()
          void search()
        }}
      >
        <input
          type="search"
          className="campaign-input"
          aria-label="Search designs"
          placeholder="Search designs from your niche"
          maxLength={120}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            if (!event.target.value) {
              latest.current++
              setResult(null)
              setBusy(false)
            }
          }}
        />
        <button type="submit" className="sr-only">
          Search
        </button>
      </form>
      {waiting ? (
        <p role="status" className="sequence-note">
          Finding designs…
        </p>
      ) : result?.error ? (
        <p role="alert" className="campaign-modal-error">
          {result.error}
        </p>
      ) : !shown.length ? (
        <p className="sequence-note">
          {result
            ? 'No matching designs. Try another word.'
            : 'No designs yet. GROS makes these in your brand style.'}
        </p>
      ) : null}
      {shown.length && !busy ? (
        <div
          className="campaign-reference-grid"
          role="group"
          aria-label={label}
        >
          {shown.map((design) => (
            <button
              type="button"
              key={design.id}
              className={chosen === design.id ? 'is-selected' : ''}
              aria-pressed={chosen === design.id}
              onClick={() => choose(design)}
            >
              {'picture' in design && design.picture ? (
                <span className="campaign-preview sequence-pack-email">
                  <EmailThumb card={design.picture} eager={false} />
                </span>
              ) : (
                <CampaignPreview
                  title={design.subject}
                  channel="email_design"
                  html={design.html}
                  text={null}
                />
              )}
              <span>
                {design.subject}
                {design.source ? <small>{design.source}</small> : null}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </>
  )
}
