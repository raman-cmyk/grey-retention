'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Route } from 'next'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import type { CampaignOpportunities } from './opportunities'

/** How often a read under way is looked at, and when to stop looking. */
const pollMs = 5_000
const maxPolls = 40

const count = (n: number) => n.toLocaleString('en-US')
const dayWords = (iso: string, timeZone?: string) =>
  new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone
  })

/** The orders behind the numbers, said once for the whole section. */
function sourceWords({ source, readAt }: CampaignOpportunities) {
  if (!source || !readAt) return null
  return `From your ${source.complete ? '' : 'newest '}${count(source.orders)} orders since ${dayWords(source.from, 'UTC')} · Updated ${dayWords(readAt)}`
}

/**
 * Groups of customers worth an email now (CAMP-OPP-001). The last saved read
 * shows with the page; numbers over a day old are read again by themselves.
 */
export function CampaignOpportunitiesPanel({
  owner,
  calendarHref
}: {
  owner: boolean
  calendarHref: Route
}) {
  const [data, setData] = useState<CampaignOpportunities | null>(null)
  const [error, setError] = useState('')
  const [chosen, setChosen] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const gone = useRef(false)

  const read = useCallback(async function read(
    refresh: boolean,
    polls = 0
  ): Promise<CampaignOpportunities | null> {
    clearTimeout(timer.current)
    try {
      const response = await fetch('/api/v1/campaign-opportunities', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refresh }),
        cache: 'no-store'
      })
      const body = await response.json()
      if (!response.ok || !Array.isArray(body?.opportunities))
        throw new Error(body?.error)
      if (gone.current) return null
      const latest = body as CampaignOpportunities
      const waiting = latest.refreshing && polls < maxPolls
      setError('')
      setData({ ...latest, refreshing: waiting })
      if (waiting)
        timer.current = setTimeout(() => void read(false, polls + 1), pollMs)
      return latest
    } catch (e) {
      if (!gone.current) {
        setData((shown) => shown && { ...shown, refreshing: false })
        setError(
          (e instanceof Error && e.message) ||
            'Your customers could not be read just now.'
        )
      }
      return null
    }
  }, [])

  useEffect(() => {
    gone.current = false
    void read(false).then((first) => {
      // Reading Klaviyo is free and read only; the database allows one at a time.
      if (
        owner &&
        first &&
        !gone.current &&
        (first.state === 'reading' ||
          ((first.stale || first.retry) && !first.refreshing))
      )
        void read(true)
    })
    return () => {
      gone.current = true
      clearTimeout(timer.current)
    }
  }, [owner, read])

  const found = data?.opportunities ?? []
  const shown = found.find((o) => o.key === chosen) ?? found[0]
  const updating = data?.refreshing === true
  const problem = error || data?.problem
  // A failed Klaviyo read is tried again when the page opens, 15 minutes later
  // at the soonest, so a button here could only pretend to do it now.
  const next = error ? (
    <button
      type="button"
      className="opportunities-action"
      onClick={() => {
        setError('')
        void read(false)
      }}
    >
      Try again
    </button>
  ) : (
    <Link href="/settings#klaviyo" className="opportunities-action">
      Check Klaviyo
    </Link>
  )
  const blocked = Boolean(data?.stale || data?.problem)

  return (
    <section className="campaign-shelf" aria-label="Opportunities">
      <header>
        <h2>Who to email next</h2>
        {data && found.length ? (
          <p className="opportunities-source" role="status">
            {updating ? 'Updating your numbers…' : sourceWords(data)}
          </p>
        ) : null}
      </header>
      {shown ? (
        <>
          {problem ? (
            <div className="opportunities-note">
              <p role="alert">{problem}</p>
              {next}
            </div>
          ) : null}
          <div className="opportunities">
            <div
              className="opportunities-list"
              role="group"
              aria-label="Customer groups"
            >
              {found.map((o) => (
                <button
                  key={o.key}
                  type="button"
                  aria-pressed={o.key === shown.key}
                  onClick={() => setChosen(o.key)}
                >
                  <span>{o.name}</span>
                  <span>{count(o.people)}</span>
                </button>
              ))}
            </div>
            <div
              className="opportunities-detail"
              role="region"
              aria-label={shown.name}
            >
              <div className="opportunities-top">
                <div>
                  <p className="opportunities-people">
                    {count(shown.people)} <small>people</small>
                  </p>
                  <h3>{shown.name}</h3>
                </div>
                {blocked ? (
                  <button
                    type="button"
                    className="opportunities-action"
                    disabled
                  >
                    {updating ? 'Updating…' : 'Create email'}
                  </button>
                ) : (
                  <Link
                    className="opportunities-action"
                    href={
                      `${calendarHref}&${shown.href.split('?')[1]}` as Route
                    }
                  >
                    Create email
                  </Link>
                )}
              </div>
              <p className="opportunities-why">{shown.why}</p>
              {data?.stale && !updating && !problem ? (
                <p>
                  {owner
                    ? 'These numbers are over a day old. Reload the page to update them.'
                    : 'These numbers are over a day old. They update when the owner opens this page.'}
                </p>
              ) : null}
              <dl className="opportunities-facts">
                <div>
                  <dt>What to send</dt>
                  <dd>{shown.send}</dd>
                </div>
                <div>
                  <dt>Who is in it</dt>
                  <dd>{shown.rule}</dd>
                </div>
                {shown.money ? (
                  <div>
                    <dt>Money</dt>
                    <dd>{shown.money}</dd>
                  </div>
                ) : null}
              </dl>
            </div>
          </div>
        </>
      ) : problem ? (
        <div className="opportunities-note">
          <p role="alert">{problem}</p>
          {next}
        </div>
      ) : data?.state === 'connect' || data?.state === 'reconnect' ? (
        <div className="opportunities-note">
          <p>
            {data.state === 'connect'
              ? 'Connect Klaviyo and GROS finds the customers who are ready to buy again.'
              : 'Your Klaviyo key stopped working. Reconnect it to see who to email next.'}
          </p>
          <Link href="/settings#klaviyo" className="opportunities-action">
            {data.state === 'connect' ? 'Connect Klaviyo' : 'Reconnect Klaviyo'}
          </Link>
        </div>
      ) : (
        <div className="opportunities-note">
          <p role="status">
            {!data
              ? 'Loading your customers…'
              : data.state === 'reading'
                ? updating
                  ? 'GROS is reading your orders in Klaviyo. This takes about a minute.'
                  : 'GROS is still reading your orders. Come back in a few minutes.'
                : 'No group stands out yet. GROS needs more orders to find one.'}
          </p>
        </div>
      )}
    </section>
  )
}
