'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import type { NextIdea } from './next-ideas'
import type { NextIdeas } from './next-ideas-read'

/** How often a read under way is looked at, and when to stop looking. */
const pollMs = 5_000
const maxPolls = 40

const count = (n: number) => n.toLocaleString('en-US')
const day = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', {
    ...options,
    timeZone: 'UTC'
  })
const shortDay = (date: string) => day(date, { month: 'short', day: 'numeric' })

/**
 * CAMP-NEXT-001: the one-time campaigns worth sending next, each on a free
 * day. Create email opens the matching designs with the idea filled in.
 */
export function NextIdeasPanel({
  owner,
  create,
  close
}: {
  owner: boolean
  create: (idea: NextIdea) => void
  close: () => void
}) {
  const [data, setData] = useState<NextIdeas | null>(null)
  const [error, setError] = useState('')
  const [chosen, setChosen] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const gone = useRef(false)

  const read = useCallback(async function read(
    refresh: boolean,
    polls = 0
  ): Promise<NextIdeas | null> {
    clearTimeout(timer.current)
    try {
      const response = await fetch('/api/v1/campaign-opportunities', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refresh }),
        cache: 'no-store'
      })
      const body = await response.json()
      if (!response.ok || !Array.isArray(body?.ideas))
        throw new Error(body?.error)
      if (gone.current) return null
      const latest = body as NextIdeas
      setError('')
      setData(latest)
      if (latest.refreshing && polls < maxPolls)
        timer.current = setTimeout(() => void read(false, polls + 1), pollMs)
      return latest
    } catch (e) {
      if (!gone.current)
        setError(
          (e instanceof Error && e.message) ||
            'Your next ideas could not be read just now.'
        )
      return null
    }
  }, [])

  useEffect(() => {
    gone.current = false
    void read(false).then((first) => {
      // Reading Klaviyo is free and read only; the database allows one at a
      // time. The ideas show meanwhile, and get their numbers when it ends.
      if (
        owner &&
        first?.state === 'ready' &&
        first.stale &&
        !first.refreshing &&
        !gone.current
      )
        void read(true)
    })
    return () => {
      gone.current = true
      clearTimeout(timer.current)
    }
  }, [owner, read])

  const ideas = data?.ideas ?? []
  const shown = ideas.find((i) => i.key === chosen) ?? ideas[0]
  const problem = shown ? '' : error || data?.problem

  return (
    <section className="campaign-shelf" aria-label="What to send next">
      <header>
        <h2>What to send next</h2>
        <button
          type="button"
          className="campaign-icon-button"
          aria-label="Close suggestions"
          onClick={close}
        >
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      {shown ? (
        <div className="opportunities">
          <div
            className="opportunities-list"
            role="group"
            aria-label="Campaign ideas"
          >
            {ideas.map((i) => (
              <button
                key={i.key}
                type="button"
                aria-pressed={i.key === shown.key}
                onClick={() => setChosen(i.key)}
              >
                <span>{i.title}</span>
                <span>{shortDay(i.date)}</span>
              </button>
            ))}
          </div>
          <div
            className="opportunities-detail"
            role="region"
            aria-label={shown.title}
          >
            <div className="opportunities-top">
              <div>
                <p className="opportunities-people">
                  {shortDay(shown.date)}{' '}
                  <small>{day(shown.date, { weekday: 'long' })}</small>
                </p>
                <h3>{shown.title}</h3>
              </div>
              {owner ? (
                <button
                  type="button"
                  className="opportunities-action"
                  onClick={() => create(shown)}
                >
                  Create email
                </button>
              ) : null}
            </div>
            <p className="opportunities-why">{shown.why}</p>
            <dl className="opportunities-facts">
              <div>
                <dt>Who gets it</dt>
                <dd>{shown.audience}</dd>
                {shown.people !== null ? (
                  <dd>{count(shown.people)} people</dd>
                ) : null}
              </div>
              <div>
                <dt>Offer</dt>
                {shown.offer ? (
                  <>
                    <dd>{shown.offer.percent}% off</dd>
                    <dd>Code {shown.offer.code}</dd>
                  </>
                ) : (
                  <dd>No offer</dd>
                )}
              </div>
              {shown.money ? (
                <div>
                  <dt>Money</dt>
                  <dd>{shown.money.words}</dd>
                  <dd>{shown.money.from}</dd>
                </div>
              ) : null}
            </dl>
          </div>
        </div>
      ) : problem ? (
        <div className="opportunities-note">
          <p role="alert">{problem}</p>
          <button
            type="button"
            className="opportunities-action"
            onClick={() => {
              setError('')
              setData(null)
              void read(false)
            }}
          >
            Try again
          </button>
        </div>
      ) : data?.state === 'connect' ? (
        <div className="opportunities-note">
          <p>Connect Klaviyo and GROS suggests your next campaigns.</p>
          <Link href="/settings#klaviyo" className="opportunities-action">
            Connect Klaviyo
          </Link>
        </div>
      ) : (
        <div className="opportunities-note">
          <p role="status">
            {!data
              ? 'Looking at your calendar, products and past emails…'
              : data.state === 'reading'
                ? 'GROS is still reading your past emails. Come back in a few minutes.'
                : data.closed
                  ? 'Nothing new to suggest on the days you are open.'
                  : 'Nothing new to suggest. Your calendar has it covered.'}
          </p>
        </div>
      )}
    </section>
  )
}
