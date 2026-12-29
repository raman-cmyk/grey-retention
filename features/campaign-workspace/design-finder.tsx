'use client'
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Search } from 'lucide-react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { CampaignPreview } from './preview'
import { formatLabel } from './contracts'
import {
  searchCampaignDesigns,
  searchHolidayDesigns,
  searchLikeDesigns
} from './design-search'
import type { CampaignDesign, DesignSearchResult } from './design-model'

export function DesignFinder({
  choose,
  initialQuery = '',
  autoBrowse = false,
  gallery = false,
  shelf = false,
  holiday = '',
  holidayDate,
  like,
  action = 'Steal this email',
  onBrowse
}: {
  /** Opens on emails with one of these words in the subject ("sale, off"). */
  like?: string
  /** What the main button of the gallery says. */
  action?: string
  /** Opens on this holiday's designs ("Christmas Day"). */
  holiday?: string
  holidayDate?: string
  initialQuery?: string
  autoBrowse?: boolean
  gallery?: boolean
  shelf?: boolean
  choose: (design: CampaignDesign) => void
  onBrowse?: (query: string) => void
}) {
  const [query, setQuery] = useState(initialQuery)
  const [result, setResult] = useState<DesignSearchResult | null>(null)
  const [busy, setBusy] = useState(Boolean(initialQuery) || autoBrowse)
  const [selected, setSelected] = useState<CampaignDesign | null>(null)
  const request = useRef(0)
  async function search(value: string) {
    const current = ++request.current
    setBusy(true)
    setResult(null)
    setSelected(null)
    try {
      const next = await (holiday && !value
        ? searchHolidayDesigns(holiday, holidayDate)
        : like !== undefined && !value
          ? searchLikeDesigns(like)
          : searchCampaignDesigns(value))
      if (current === request.current) setResult(next)
    } catch {
      if (current === request.current)
        setResult({
          items: [],
          error: 'Could not search your campaign library. Try again.'
        })
    } finally {
      if (current === request.current) setBusy(false)
    }
  }
  useEffect(() => {
    if (!initialQuery && !autoBrowse) return
    const current = ++request.current
    let cancelled = false
    void (
      holiday && !initialQuery
        ? searchHolidayDesigns(holiday, holidayDate)
        : like !== undefined && !initialQuery
          ? searchLikeDesigns(like)
          : searchCampaignDesigns(initialQuery)
    ).then(
      (next) => {
        if (!cancelled && request.current === current) {
          setResult(next)
          setBusy(false)
        }
      },
      () => {
        if (!cancelled && request.current === current) {
          setResult({
            items: [],
            error: 'Could not search your campaign library. Try again.'
          })
          setBusy(false)
        }
      }
    )
    return () => {
      cancelled = true
    }
  }, [initialQuery, autoBrowse, holiday, holidayDate, like])
  if (shelf || gallery) {
    const designs = result?.items.slice(0, shelf ? 5 : undefined) ?? []
    const tile = (design: CampaignDesign) => (
      <article
        key={design.id}
        className={selected?.id === design.id ? 'is-selected' : ''}
      >
        {gallery ? (
          <button
            type="button"
            className="campaign-reference-tile-choice"
            aria-label={design.subject}
            aria-pressed={selected?.id === design.id}
            onClick={() => setSelected(design)}
          >
            <CampaignPreview
              title={design.subject}
              channel={design.channel}
              html={design.html}
              text={design.text}
            />
          </button>
        ) : (
          <CampaignPreview
            title={design.subject}
            channel={design.channel}
            html={design.html}
            text={design.text}
          />
        )}
        <div className="campaign-reference-tile-footer">
          <strong>{design.source}</strong>
          {shelf ? (
            <button
              type="button"
              aria-label={`Steal ${design.subject}`}
              onClick={() => choose(design)}
            >
              Steal
            </button>
          ) : null}
        </div>
      </article>
    )
    return (
      <section
        className={
          shelf
            ? 'campaign-shelf campaign-design-shelf'
            : 'campaign-design-gallery'
        }
        aria-label="Find a campaign design"
      >
        {shelf ? (
          <header>
            <h2>Steal a design</h2>
            <div className="campaign-shelf-controls">
              <form
                role="search"
                onSubmit={(event) => {
                  event.preventDefault()
                  void search(query.trim())
                }}
              >
                <input
                  type="search"
                  aria-label="Search email designs"
                  placeholder="Search any email design"
                  value={query}
                  maxLength={120}
                  onChange={(event) => {
                    const next = event.target.value
                    setQuery(next)
                    if (!next && query) void search('')
                  }}
                />
                <button type="submit" className="sr-only">
                  Find designs
                </button>
              </form>
              <button
                className="campaign-shelf-link"
                type="button"
                onClick={onBrowse ? () => onBrowse(query.trim()) : undefined}
              >
                See all
              </button>
            </div>
          </header>
        ) : (
          <div className="campaign-design-gallery-controls">
            <form
              role="search"
              onSubmit={(e) => {
                e.preventDefault()
                void search(query.trim())
              }}
            >
              <input
                type="search"
                aria-label="Search campaign designs"
                placeholder={
                  initialQuery ? 'Search any email design' : 'Search any email'
                }
                value={query}
                maxLength={120}
                onChange={(e) => setQuery(e.target.value)}
              />
              <button type="submit" className="sr-only">
                Find designs
              </button>
            </form>
            <button
              type="button"
              aria-pressed={!query}
              onClick={() => {
                setQuery('')
                void search('')
              }}
            >
              {holiday
                ? 'Holiday'
                : like !== undefined
                  ? 'For this email'
                  : 'Your niche'}
            </button>
            {like !== undefined ? null : <Link href="/inspiration">All</Link>}
          </div>
        )}
        {busy ? (
          <p role="status" className="campaign-design-notice">
            Finding designs…
          </p>
        ) : null}
        {result?.error ? (
          <p role="alert" className="campaign-design-notice">
            {result.error}
          </p>
        ) : null}
        {result && !result.error && !designs.length ? (
          <p className="campaign-design-notice">
            {query
              ? 'No matching designs yet.'
              : holiday || like !== undefined
                ? `No ${holiday ? 'holiday ' : ''}designs yet. Search for any email above.`
                : 'Designs from your competitor library will appear here.'}
          </p>
        ) : null}
        {holiday && designs.length && designs.every((d) => d.otherHoliday) ? (
          <p className="campaign-design-notice">
            No {holiday} designs yet. These are from other holidays.
          </p>
        ) : null}
        {designs.some((d) => !d.otherHoliday) ? (
          <div className="campaign-reference-tiles">
            {designs.filter((d) => !d.otherHoliday).map(tile)}
          </div>
        ) : null}
        {designs.some((d) => d.otherHoliday) ? (
          <section
            className="campaign-other-holidays"
            aria-label={like !== undefined ? 'Other designs' : 'Other holidays'}
          >
            {designs.every((d) => d.otherHoliday) ? null : (
              <h3>{like !== undefined ? 'Other designs' : 'Other holidays'}</h3>
            )}
            <div className="campaign-reference-tiles">
              {designs.filter((d) => d.otherHoliday).map(tile)}
            </div>
          </section>
        ) : null}
        {gallery ? (
          <footer className="campaign-modal-footer">
            <button
              type="button"
              className="campaign-button"
              disabled={!selected}
              onClick={() => {
                if (selected) choose(selected)
              }}
            >
              {action}
            </button>
          </footer>
        ) : null}
      </section>
    )
  }
  return (
    <section
      className="campaign-section campaign-design-finder"
      aria-label="Find a campaign design"
    >
      <div className="campaign-section-heading">
        <div>
          <h2 className="type-heading">Find a campaign design</h2>
          <p>Tell us what you want to send. Steal a design, make it yours.</p>
        </div>
        <Link href="/inspiration" className="campaign-text-button">
          Your competitor library <ArrowRight size={16} />
        </Link>
      </div>
      <form
        className="campaign-design-search"
        onSubmit={(e) => {
          e.preventDefault()
          void search(query)
        }}
        role="search"
      >
        <Search size={22} aria-hidden="true" />
        <input
          aria-label="Search campaign designs"
          value={query}
          maxLength={120}
          placeholder="Try a product drop, founder note, or a summer sale…"
          onChange={(e) => setQuery(e.target.value)}
        />
        <button className="campaign-button" type="submit">
          Find designs <ArrowRight size={18} />
        </button>
      </form>
      <div
        className="campaign-search-suggestions"
        aria-label="Campaign search ideas"
      >
        {['Product drop', 'Restock', 'Founder note', 'Sale'].map((term) => (
          <button
            key={term}
            type="button"
            onClick={() => {
              setQuery(term)
              void search(term)
            }}
          >
            {term}
          </button>
        ))}
      </div>
      <div aria-live="polite" aria-busy={busy}>
        {busy ? (
          <p role="status">Finding designs in your competitor library…</p>
        ) : result?.error ? (
          <p role="alert" className="campaign-error">
            {result.error}
          </p>
        ) : result ? (
          result.items.length ? (
            <div className="campaign-card-grid campaign-design-results">
              {result.items.map((design) => (
                <article key={design.id} className="campaign-reference-result">
                  <CampaignPreview
                    title={design.subject}
                    channel={design.channel}
                    html={design.html}
                    text={design.text}
                  />
                  <div>
                    <p>
                      {design.source} · {formatLabel[design.channel]}
                    </p>
                    <h3 className="type-body-strong">{design.subject}</h3>
                    <button
                      type="button"
                      className="campaign-button"
                      onClick={() => choose(design)}
                    >
                      Use this design <ArrowRight size={18} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p>
              No matching designs yet. Try another search or{' '}
              <Link href="/inspiration">follow more competitors</Link> to grow
              your library.
            </p>
          )
        ) : null}
      </div>
    </section>
  )
}
