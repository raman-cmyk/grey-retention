'use client'
import { useRef, useState } from 'react'
import type { Route } from 'next'
import { Sparkles } from 'lucide-react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import type { CampaignOpportunities } from './opportunities'
export function CampaignOpportunitiesPanel({
  owner,
  calendarHref
}: {
  owner: boolean
  calendarHref: Route
}) {
  const [data, setData] = useState<CampaignOpportunities | null>(null)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [refreshing, setRefreshing] = useState(false)
  const [visible, setVisible] = useState(false)
  const [category, setCategory] = useState('All')
  const [expanded, setExpanded] = useState(false)
  const [details, setDetails] = useState<string | null>(null)
  const request = useRef(false)

  async function read(refresh = false) {
    if (request.current) return
    request.current = true
    setBusy(true)
    setError('')
    try {
      const r = await fetch('/api/v1/campaign-opportunities', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refresh }),
        cache: 'no-store'
      })
      const body = await r.json()
      if (!r.ok || !body || !Array.isArray(body.opportunities))
        throw new Error(body?.error ?? 'Opportunities could not be read.')
      const findings = body as CampaignOpportunities & { refreshing?: boolean }
      setData(findings)
      setCategory((current) =>
        current === 'All' ||
        findings.opportunities.some((item) => item.category === current)
          ? current
          : 'All'
      )
      setDetails((current) =>
        findings.opportunities.some((item) => item.key === current)
          ? current
          : null
      )
      setVisible(true)
      setRefreshing(body.refreshing === true)
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Opportunities could not be read.'
      )
    } finally {
      request.current = false
      setBusy(false)
    }
  }
  const groups = data
    ? [...new Set(data.opportunities.map((o) => o.category))]
    : []
  const findings = (data?.opportunities ?? []).filter(
    (o) => category === 'All' || o.category === category
  )
  return (
    <section
      className="campaign-opportunities"
      aria-label="Customer opportunities"
    >
      {!visible ? (
        <div className="campaign-opportunities-intro">
          <div>
            <span className="campaign-opportunities-label">
              <Sparkles size={16} aria-hidden="true" /> GROS opportunity finder
            </span>
            <h2>Find money in your customer list</h2>
            <p>
              GROS looks at what your customers bought and when, and finds
              groups that are ready to buy again.
            </p>
            <div className="campaign-opportunities-examples">
              {[
                'Due for a refill',
                'Open emails, never buy',
                'Ready for a 2nd product'
              ].map((label) => (
                <span key={label}>
                  {label}
                  <small>? people</small>
                </span>
              ))}
            </div>
          </div>
          <button
            className="campaign-opportunities-start"
            type="button"
            disabled={busy}
            onClick={() => {
              if (data) setVisible(true)
              else void read(owner)
            }}
          >
            <Sparkles size={22} aria-hidden="true" />{' '}
            {data ? 'Show findings' : 'Find opportunities'}
          </button>
        </div>
      ) : null}
      {busy ? <p role="status">Reading customer findings…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {visible && data?.warning ? <p>{data.warning}</p> : null}
      {visible && refreshing ? (
        <p role="status">
          A refresh was requested. Check findings again in a moment.
        </p>
      ) : null}
      {visible && data ? (
        <>
          <header className="campaign-opportunities-heading">
            <div>
              <h2>GROS found {data.opportunities.length} opportunities</h2>
              {data.readAt ? (
                <p>
                  Customer data read{' '}
                  {new Date(data.readAt).toLocaleDateString()}
                </p>
              ) : null}
            </div>
            <div>
              {owner ? (
                <button
                  type="button"
                  className="campaign-shelf-link"
                  disabled={busy}
                  onClick={() => void read(true)}
                >
                  Look again
                </button>
              ) : null}
              <button
                type="button"
                className="campaign-shelf-link"
                onClick={() => setVisible(false)}
              >
                Hide
              </button>
            </div>
          </header>
          {refreshing ? (
            <button
              type="button"
              className="campaign-text-button"
              disabled={busy}
              onClick={() => void read()}
            >
              Check findings
            </button>
          ) : null}
          {data.opportunities.length ? (
            <div className="campaign-opportunities-results">
              <div
                className="campaign-filters"
                role="group"
                aria-label="Opportunity category"
              >
                {['All', ...groups].map((group) => (
                  <button
                    type="button"
                    key={group}
                    className={category === group ? 'active' : ''}
                    aria-pressed={category === group}
                    onClick={() => {
                      setCategory(group)
                      setExpanded(false)
                      setDetails(null)
                    }}
                  >
                    {group}
                  </button>
                ))}
              </div>
              <div className="campaign-table-scroll">
                <table className="campaign-opportunities-table">
                  <thead>
                    <tr>
                      <th>Who</th>
                      <th>What GROS noticed</th>
                      <th>GROS idea</th>
                    </tr>
                  </thead>
                  <tbody>
                    {findings.slice(0, expanded ? undefined : 8).map((o) => (
                      <tr key={o.key}>
                        <td>
                          <strong>{o.name}</strong>
                          <span>
                            {o.people.toLocaleString()} people · {o.category}
                          </span>
                        </td>
                        <td>
                          {o.why}
                          {details === o.key ? <p>{o.rule}</p> : null}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="campaign-text-button"
                            aria-expanded={details === o.key}
                            onClick={() =>
                              setDetails((key) =>
                                key === o.key ? null : o.key
                              )
                            }
                          >
                            See who
                          </button>
                          {o.canBuild ? (
                            <Link
                              href={
                                `${calendarHref}&${o.href.split('?')[1]}` as Route
                              }
                            >
                              Build this
                            </Link>
                          ) : (
                            <span>Refresh to review</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {findings.length > 8 ? (
                <button
                  type="button"
                  className="campaign-text-button"
                  aria-expanded={expanded}
                  onClick={() => setExpanded((showing) => !showing)}
                >
                  {expanded ? 'Show fewer' : `Show ${findings.length - 8} more`}
                </button>
              ) : null}
            </div>
          ) : data.state === 'ready' ? (
            <p>No supported opportunities were found in this read.</p>
          ) : null}
        </>
      ) : null}
    </section>
  )
}
