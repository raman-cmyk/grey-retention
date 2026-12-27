import type { Route } from 'next'
import { ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { giveNewVisitorOffer } from '@/features/popups/offer-actions'
import { OffersForm } from './offers-form'
import type { OffersView } from './page'
import { neverDiscountGroups, shopperGroups } from './plan'
import { cardFits, whoGetsWhat } from './who'
import { moneyWords, offerCards } from './words'
import styles from './offers.module.css'

const editHref = '/brand?tab=offers&edit=1' as Route

/**
 * POP-OFFER-202: Brand, Offers. What the owner confirmed: what new visitors
 * get, the limit it stays inside, and everything else the store gives. A
 * live popup that still gives something else says so, with the one button
 * that brings it in line.
 */
export function OffersPage({
  view,
  canEdit,
  editing = false
}: {
  view: OffersView
  canEdit: boolean
  editing?: boolean
}) {
  const plan = view.plan
  const money = (n: number) => moneyWords(n, view.currency)
  if (canEdit && editing)
    return (
      <div className={styles.page}>
        <div className={styles.top}>
          <h2>What can GROS offer shoppers?</h2>
        </div>
        <OffersForm view={view} from="brand" />
      </div>
    )
  if (!plan)
    return (
      <div className={styles.page}>
        <div className={styles.top}>
          <div>
            <h2>Your offers</h2>
            <p>Choose what new visitors get. Every new popup uses it.</p>
          </div>
          {canEdit ? (
            <ButtonLink href={editHref} label="Choose your offers" />
          ) : null}
        </div>
      </div>
    )
  const cards = offerCards(view)
  const fits = (c: (typeof cards)[number]) => cardFits(c, view)
  const who = whoGetsWhat(view, money)
  const visitor = who[0]!
  // What a live popup should be giving now, group by group.
  const wanted = Object.fromEntries(
    who
      .slice(1)
      .flatMap((w) =>
        w.state === 'own' && w.card && w.card.id !== visitor.card?.id
          ? [[w.key, w.card.id]]
          : []
      )
  )
  const behind =
    visitor.state === 'gone'
      ? []
      : view.live.filter(
          (p) =>
            !p.oneOffer &&
            (p.offerId !== (visitor.card?.id ?? null) ||
              shopperGroups.some(({ key }) => p.groups[key] !== wanted[key]))
        )
  const never = neverDiscountGroups.filter((g) =>
    plan.neverDiscount.includes(g.key)
  )
  return (
    <div className={styles.page}>
      <div className={styles.top}>
        <div>
          <h2>Your offers</h2>
          <p>Every new popup uses these.</p>
        </div>
        {canEdit ? <ButtonLink href={editHref} label="Edit offers" /> : null}
      </div>
      {behind.map((p) => (
        <div key={p.id} className={styles.warn}>
          <span>
            Your live popup “{p.name}” still gives your earlier offers.
          </span>
          {canEdit ? (
            <ActionButton
              action={giveNewVisitorOffer.bind(null, p.id)}
              label="Update the popup"
              size="row"
            />
          ) : null}
        </div>
      ))}
      <div className={styles.columns}>
        <WhoGetsWhat view={view} />
        <section
          className={`${styles.section} ${styles.limit}`}
          aria-labelledby="offers-limit"
        >
          <h2 id="offers-limit">Your limit</h2>
          <div>
            <p className={styles.big}>{view.maxDiscountPercent ?? 0}% off</p>
            {plan.maxCost !== null ? (
              <p className={styles.or}>or {money(plan.maxCost)} an order</p>
            ) : null}
          </div>
          <p>GROS never goes above it.</p>
        </section>
      </div>
      <div className={styles.halves}>
        <section className={styles.section} aria-labelledby="offers-all">
          <h2 id="offers-all">What shoppers can get</h2>
          {cards.some(fits) ? (
            <ul className={styles.pills}>
              {cards.filter(fits).map((c) => (
                <li key={c.value} data-on="true">
                  {c.label}
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.under}>Nothing yet.</p>
          )}
        </section>
        <section className={styles.section} aria-labelledby="offers-never">
          <h2 id="offers-never">Never discounted</h2>
          {never.length ? (
            <ul className={styles.pills}>
              {never.map((g) => (
                <li key={g.key}>{g.label}</li>
              ))}
            </ul>
          ) : (
            <p className={styles.under}>Nothing is left out.</p>
          )}
        </section>
      </div>
    </div>
  )
}

/** "Who gets what", read only: Brand's Offers part and the end of setup. */
export function WhoGetsWhat({ view }: { view: OffersView }) {
  const money = (n: number) => moneyWords(n, view.currency)
  return (
    <section
      className={`${styles.section} ${styles.table}`}
      aria-labelledby="offers-who"
    >
      <div className={styles.tableTop}>
        <h2 id="offers-who">Who gets what</h2>
      </div>
      <ul>
        {whoGetsWhat(view, money).map((w) => (
          <li
            key={w.key}
            className={styles.line}
            data-same={w.state === 'same' || undefined}
          >
            <span>
              {w.name}
              {w.who ? <small>{w.who}</small> : null}
            </span>
            <span>
              {w.state === 'gone'
                ? 'Choose again'
                : w.state === 'same'
                  ? 'Same as new visitors'
                  : (w.card?.label ?? 'No offer')}
              {w.state === 'own' && w.card?.code ? (
                <small>Code {w.card.code}</small>
              ) : null}
            </span>
            <span>
              {w.state === 'gone'
                ? ''
                : !w.card
                  ? money(0)
                  : w.card.cost === null
                    ? `${w.card.percent}%`
                    : money(w.card.cost)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
