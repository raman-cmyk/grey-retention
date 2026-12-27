import type { Route } from 'next'
import { ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { giveNewVisitorOffer } from '@/features/popups/offer-actions'
import { OffersForm } from './offers-form'
import type { OffersView } from './page'
import { neverDiscountGroups, offerWithinLimit } from './plan'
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
  const choice = plan.newVisitor
  const card =
    choice.kind === 'none' ? null : cards.find((c) => c.id === choice.id)
  const fits = (c: (typeof cards)[number]) =>
    c.percent !== null
      ? c.percent <= (view.capPercent ?? 0)
      : offerWithinLimit({ cost: c.cost! }, plan.maxCost)
  const gone = choice.kind !== 'none' && (!card || !fits(card))
  const behind = gone
    ? []
    : view.live.filter((p) => p.offerId !== (card?.id ?? null))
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
            Your live popup “{p.name}” still gives {p.label ?? 'no offer'}.
          </span>
          {canEdit ? (
            <ActionButton
              action={giveNewVisitorOffer.bind(null, p.id)}
              label={card ? `Change it to ${card.label}` : 'Take the offer off'}
              size="row"
            />
          ) : null}
        </div>
      ))}
      <div className={styles.columns}>
        <section
          className={`${styles.section} ${styles.visitor}`}
          aria-labelledby="offers-visitor"
        >
          <h2 id="offers-visitor">New visitors get</h2>
          <p className={styles.big}>
            {gone ? 'Choose again' : (card?.label ?? 'No offer')}
          </p>
          <p className={styles.under}>
            {gone
              ? 'What you chose has ended or is above your limit.'
              : card
                ? [
                    card.cost === null ? null : `Costs you ${money(card.cost)}`,
                    card.code ? `Code ${card.code}` : 'No code needed'
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : 'They only join your list.'}
          </p>
        </section>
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
