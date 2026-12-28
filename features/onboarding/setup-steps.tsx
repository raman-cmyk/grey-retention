import { Check } from 'lucide-react'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { OffersForm } from '@/features/offers/offers-form'
import { offerCards } from '@/features/offers/words'
import type { SetupView } from './flow'
import { maxFollowed, type SetupRivals } from './rivals'
import {
  followRival,
  followSuggestion,
  hideRival,
  skipRivals
} from './setup-actions'
import { SetupForm } from './setup-form'
import {
  Facts,
  OwnerOnly,
  PageEnd,
  Panel,
  setupPath,
  Title
} from './setup-parts'
import styles from './setup.module.css'

/**
 * The Offers and Rivals steps of `/setup` (UI-ONBd, UI-ONBe), on the actions
 * Brand and the Inspiration page use: the owner's buttons only, the offers
 * and followed brands as saved.
 */
/** A brand's first letter: GROS keeps no logo of a brand you follow. */
function Letter({ name }: { name: string }) {
  return (
    <span aria-hidden className={styles.letter}>
      {name.trim()[0]?.toUpperCase() ?? '·'}
    </span>
  )
}

/** What a new visitor gets, as chosen: "Free shipping", "No offer". */
function newVisitorWords({ shop }: SetupView): string {
  const pick = shop?.plan?.newVisitor
  if (!shop || !pick) return 'Not set'
  if (pick.kind === 'none') return 'No offer'
  return offerCards(shop).find((c) => c.id === pick.id)?.label ?? 'Not set'
}

/** Codes in the store that give more than the owner's limit: never used. */
function AboveLimit({ shop }: { shop: NonNullable<SetupView['shop']> }) {
  const limit = shop.maxDiscountPercent
  const codes =
    limit === null ? [] : shop.codes.filter((c) => c.percent > limit)
  if (!codes.length) return null
  return (
    <Panel
      id="above"
      title="Doesn’t match your limit"
      note={`GROS does not use these. Raise your limit of ${limit}% to use them`}
    >
      <ul className={styles.rows}>
        {codes.map((c) => (
          <li key={c.code} className={styles.row}>
            <strong>{c.code}</strong>
            <span className={styles.note}>{c.percent}% off</span>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

/**
 * Offers (POP-OFFER-202): the limits and what a new visitor gets, on the
 * form Brand uses. Everyone but the owner sees what was chosen.
 */
export function OffersStep({ view }: { view: SetupView }) {
  const shop = view.shop
  return (
    <>
      <Title text="What can GROS offer?" />
      {view.owner && shop ? <AboveLimit shop={shop} /> : null}
      {view.owner && shop ? (
        <OffersForm view={shop} from="setup" />
      ) : (
        <>
          <Facts
            items={[
              [
                'Biggest discount',
                shop?.maxDiscountPercent == null
                  ? 'Not set'
                  : `${shop.maxDiscountPercent}%`
              ],
              ['New visitors get', newVisitorWords(view)]
            ]}
          />
          <OwnerOnly />
        </>
      )}
    </>
  )
}

export function RivalsStep({
  view,
  rivals
}: {
  view: SetupView
  rivals: SetupRivals | null
}) {
  const following = rivals?.following ?? []
  // Follow only while there is room (the Inspiration page's own limit).
  const room = following.length < maxFollowed
  return (
    <>
      <Title text="Your rivals" />
      <p className={styles.intro}>
        GROS watches what they send, so your plan starts with ideas that already
        work.
      </p>
      {/* One place for the rows' answers, kept when the list empties. */}
      <ActionAnswers>
        {!rivals ? (
          <p className="type-body text-[var(--stone)]">
            Your rivals could not be read just now. Open setup again in a
            minute.
          </p>
        ) : (
          <>
            {following.length ? (
              <ul aria-label="Brands you follow" className={styles.brands}>
                {following.map((label) => (
                  <li key={label} className={styles.brand} data-on="true">
                    <Letter name={label} />
                    <span className={styles.brandWords}>
                      <strong>{label}</strong>
                      <span>Following</span>
                    </span>
                    <Check size={18} aria-hidden="true" />
                  </li>
                ))}
              </ul>
            ) : null}
            <section
              aria-labelledby="setup-suggested"
              className="flex w-full flex-col gap-[var(--space-4)]"
            >
              <h2 id="setup-suggested" className="type-heading">
                Brands like yours
              </h2>
              {rivals.suggestions === null ? (
                <p className="type-body text-[var(--stone)]">
                  Suggestions could not be read just now.
                </p>
              ) : rivals.suggestions.length === 0 ? (
                <p className="type-body text-[var(--stone)]">
                  No brands to suggest yet.
                </p>
              ) : (
                <ul aria-label="Brands like yours" className={styles.brands}>
                  {rivals.suggestions.map((x) => (
                    <li key={x.captureId} className={styles.brand}>
                      <Letter name={x.name} />
                      <span className={styles.brandWords}>
                        <strong>{x.name}</strong>
                        <span>
                          {[x.domain, x.reason].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                      {view.owner ? (
                        <span className={styles.brandButtons}>
                          {x.followable && room ? (
                            <ActionButton
                              action={followSuggestion}
                              label="Follow"
                              spokenLabel={x.name}
                              kind="outline"
                              size="row"
                              fields={{ domain: x.domain }}
                            />
                          ) : null}
                          <ActionButton
                            action={hideRival}
                            label="Hide"
                            spokenLabel={x.name}
                            kind="quiet"
                            size="row"
                            fields={{ capture: x.captureId }}
                          />
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {view.owner && rivals.sample && room ? (
              <SetupForm
                action={followRival}
                label="Follow"
                kind="outline"
                fields={[
                  {
                    name: 'domain',
                    label: 'A brand’s website',
                    inputMode: 'url',
                    autoComplete: 'off',
                    spellCheck: false,
                    maxLength: 300,
                    required: true
                  }
                ]}
              />
            ) : null}
          </>
        )}
        {!view.owner ? (
          <OwnerOnly />
        ) : (
          <PageEnd note="Change this any time in Inspiration">
            {following.length ? (
              <ButtonLink href={setupPath()} label="Continue" size="focus" />
            ) : (
              <ActionButton
                action={skipRivals}
                label="Skip for now"
                kind="outline"
                size="focus"
              />
            )}
          </PageEnd>
        )}
      </ActionAnswers>
    </>
  )
}
