'use client'

import { useState } from 'react'
import { sourceName } from './known'
import type { BrandOfferInventory } from './offers'
import styles from './offer-inventory.module.css'

const kinds: Record<string, string> = {
  percent: 'Discount',
  amount: 'Discount',
  percent_off: 'Discount',
  amount_off: 'Discount',
  shipping: 'Free shipping',
  free_shipping: 'Free shipping',
  gift: 'Free gift',
  bundle: 'Bundle',
  bogo: 'Buy one, get one',
  multibuy: 'Multi-buy',
  subscription: 'Subscription',
  loyalty: 'Rewards',
  referral: 'Referral',
  signup: 'Signup',
  sale: 'Sale',
  code: 'Promo code'
}

export function OfferInventory({
  inventory
}: {
  inventory: BrandOfferInventory
}) {
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('')
  const money = (n: number) =>
    inventory.currency
      ? new Intl.NumberFormat('en', {
          style: 'currency',
          currency: inventory.currency,
          maximumFractionDigits: 2
        }).format(n)
      : '—'
  const rows = inventory.offers.filter(
    (o) =>
      (!kind || (kinds[o.kind] ?? 'Other') === kind) &&
      [o.label, o.terms, o.code]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase())
  )
  const types = [
    ...new Set(inventory.offers.map((o) => kinds[o.kind] ?? 'Other'))
  ].sort()
  const leader = inventory.offers.find((o) => o.key === inventory.leading)
  return (
    <div className={styles.inventory}>
      <div className={styles.toolbar}>
        {inventory.offers.length > 0 ? (
          <div className={styles.filters}>
            <input
              type="search"
              aria-label="Search offers"
              placeholder="Search offers"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select
              aria-label="Offer type"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              <option value="">All types</option>
              {types.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </div>
        ) : null}
      </div>
      {inventory.offers.length ? (
        <>
          <p className={styles.verdict}>
            {leader ? (
              <>
                Leading offer: <strong>{leader.terms}</strong> ·{' '}
                {money(leader.results!.rpr)} per recipient
              </>
            ) : (
              'No leading offer yet. Each offer needs results from at least 3 comparable campaigns.'
            )}
          </p>
          {inventory.historyPartial ? (
            <p role="status" className={styles.verdict}>
              Some campaign results are missing. Comparison uses the results
              available.
            </p>
          ) : null}
          <div
            className={styles.scroll}
            role="region"
            aria-label="Captured offers"
            tabIndex={0}
          >
            <table className={styles.table}>
              <caption className="sr-only">
                Store offers and matched campaign results from the last 90 days
              </caption>
              <thead>
                <tr>
                  <th scope="col">Offer</th>
                  <th scope="col">Found in</th>
                  <th scope="col">Campaigns</th>
                  <th scope="col">Revenue</th>
                  <th scope="col">Per recipient</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => (
                  <tr key={o.key}>
                    <td>
                      <div className={styles.offer}>
                        <strong>{o.label}</strong>
                        {inventory.leading === o.key ? (
                          <span className={styles.leading}>Leading</span>
                        ) : null}
                      </div>
                      <p>{o.terms}</p>
                      {o.code ? (
                        <span className={styles.code}>Code: {o.code}</span>
                      ) : null}
                      <details>
                        <summary>Details</summary>
                        <div className={styles.details}>
                          <p>
                            {kinds[o.kind] ?? 'Offer'} · {o.campaigns} matched
                            campaigns
                            {o.combined
                              ? ` · ${o.combined} with combined offers`
                              : ''}
                          </p>
                          {o.sources.map((s, i) => (
                            <p key={i}>
                              {s.url ? (
                                <a
                                  href={s.url}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  {sourceName(s.source)}
                                </a>
                              ) : (
                                sourceName(s.source)
                              )}
                              {s.at
                                ? ` · ${new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(s.at))}`
                                : ''}
                              <br />
                              {s.quote}
                            </p>
                          ))}
                          {o.results ? (
                            <p>
                              {o.results.recipients.toLocaleString()} recipients
                              {o.results.orders !== null
                                ? ` · ${o.results.orders.toLocaleString()} orders`
                                : ''}
                            </p>
                          ) : (
                            <p>No comparable campaign results.</p>
                          )}
                        </div>
                      </details>
                    </td>
                    <td>
                      {[
                        ...new Set(o.sources.map((s) => sourceName(s.source)))
                      ].join(', ')}
                    </td>
                    <td>{o.results?.campaigns ?? '—'}</td>
                    <td>{o.results ? money(o.results.revenue) : '—'}</td>
                    <td>{o.results ? money(o.results.rpr) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!rows.length ? (
              <p className={styles.empty}>No offers match your search.</p>
            ) : null}
          </div>
          <details className={styles.method}>
            <summary>How results are compared</summary>
            <p>
              Revenue per recipient uses matched Klaviyo campaigns from the last
              90 days. Campaigns need at least 100 recipients and 5 days of
              results. Combined offers and A/B tests are excluded. A leading
              offer needs 3 campaigns and another eligible offer to compare.
              This shows observed performance; audiences and timing can affect
              results.
            </p>
            {inventory.historyAt ? (
              <p>
                Results read{' '}
                {new Intl.DateTimeFormat('en', {
                  dateStyle: 'medium',
                  timeZone: 'UTC'
                }).format(new Date(inventory.historyAt))}
                .
              </p>
            ) : null}
            <p>
              Discovered offers and codes need approval before use. Past email
              offers may have ended.
            </p>
          </details>
        </>
      ) : (
        <p className={styles.empty}>
          No offers captured yet. Website and email reads collect shipping
          deals, gifts, bundles, signup incentives and other promotions.
        </p>
      )}
    </div>
  )
}
