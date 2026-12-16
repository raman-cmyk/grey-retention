'use client'
import { useState } from 'react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import type { CampaignOpportunities } from './opportunities'
export function CampaignOpportunitiesPanel({ owner }: { owner: boolean }) {
  const [data, setData] = useState<CampaignOpportunities | null>(null)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [refreshing, setRefreshing] = useState(false)
  const [visible, setVisible] = useState(false)
  const [category, setCategory] = useState('All')
  const [expanded, setExpanded] = useState(false)
  const [details, setDetails] = useState<string | null>(null)
  async function read(refresh = false) {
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
      if (!r.ok)
        throw new Error(body.error ?? 'Opportunities could not be read.')
      setData(body)
      setVisible(true)
      setRefreshing(refresh)
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Opportunities could not be read.'
      )
    } finally {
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
      <div className="campaign-section-heading">
        <h2 className="type-heading">Find opportunities</h2>
        <button
          type="button"
          className="campaign-text-button"
          disabled={busy}
          onClick={() => {
            if (visible) setVisible(false)
            else if (data) setVisible(true)
            else void read(owner)
          }}
        >
          {visible
            ? 'Hide findings'
            : data
              ? 'Show findings'
              : 'Find opportunities'}
        </button>
      </div>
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
          {data.readAt ? (
            <p>Customer data read {new Date(data.readAt).toLocaleString()}</p>
          ) : null}
          {owner ? (
            <button
              type="button"
              className="campaign-text-button"
              disabled={busy}
              onClick={() => void read(true)}
            >
              Refresh customer data
            </button>
          ) : null}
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
            <>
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
                      <th>What the data shows</th>
                      <th>Actions</th>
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
                            <Link href={o.href}>Build this</Link>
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
            </>
          ) : data.state === 'ready' ? (
            <p>No supported opportunities were found in this read.</p>
          ) : null}
        </>
      ) : null}
    </section>
  )
}
