import type { FooterBrandView } from '@/features/brand-footer/data'
import { FooterPicker } from '@/features/brand-footer/picker'
import { CalendarDays, Check, Gift } from 'lucide-react'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { OffersForm } from '@/features/offers/offers-form'
import { WhoGetsWhat } from '@/features/offers/offers-page'
import { offerCards } from '@/features/offers/words'
import type { SetupView } from './flow'
import { klaviyoWorking } from './flow-model'
import { maxFollowed, type SetupRivals } from './rivals'
import {
  connectSetupKlaviyo,
  finishSetup,
  followRival,
  followSuggestion,
  hideRival,
  skipRivals
} from './setup-actions'
import { SetupForm } from './setup-form'
import { Facts, OwnerOnly, setupPath, Title } from './setup-parts'
import styles from './setup.module.css'

/**
 * The Klaviyo, Offers and Rivals steps of `/setup` and its finish
 * (UI-ONBd, UI-ONBe), on the actions the Settings cards and the
 * Inspiration page use: the owner's buttons only, a key never shown back
 * (only its masked hint), the offers and followed brands as saved.
 */
export function KlaviyoStep({ view }: { view: SetupView }) {
  const k = view.klaviyo
  const working = klaviyoWorking(k, view.liveKeys)
  const problem =
    k?.keyStatus === 'refused'
      ? 'Klaviyo key stopped working. Reconnect with a new key.'
      : k?.status === 'expired'
        ? 'This connection has expired. Paste a new key to reconnect.'
        : k?.status === 'error'
          ? 'This connection stopped working. Paste a new key to reconnect.'
          : k?.status === 'connected' && !working
            ? 'Sample connection. Paste your real key to connect your Klaviyo.'
            : null
  return (
    <>
      <Title text="Connect Klaviyo" />
      <p className={styles.intro}>
        One key, and GROS knows your products, your shoppers and every email you
        sent.
      </p>
      {working && k ? (
        <>
          <div className={styles.card}>
            <Facts
              items={[
                ['Account', k.accountLabel ?? 'Sample account'],
                ['Key', k.keyHint ?? 'Saved']
              ]}
            />
          </div>
          {k.mode === 'sample' ? (
            <p className="type-caption text-[var(--stone)]">
              Sample data. Nothing is sent to Klaviyo.
            </p>
          ) : null}
        </>
      ) : null}
      {problem ? (
        <p className="type-body text-[var(--signal-ink)]">{problem}</p>
      ) : null}
      {!view.owner ? (
        <OwnerOnly />
      ) : working ? (
        <ButtonLink href={setupPath()} label="Continue" size="focus" />
      ) : view.keyCheck === 'off' ? (
        <>
          <p className="type-body text-[var(--stone)]">
            Connecting Klaviyo is not switched on yet.
          </p>
          <ButtonLink href="/home" label="Open Home" size="focus" />
        </>
      ) : (
        <>
          <section className={styles.card} aria-labelledby="setup-key-how">
            <h2 id="setup-key-how">Get your key in a minute</h2>
            <ol className={styles.how}>
              <li>
                <span>
                  Open{' '}
                  <a
                    href="https://www.klaviyo.com/settings/account/api-keys"
                    target="_blank"
                    rel="noreferrer"
                  >
                    API keys in Klaviyo
                    <span className="sr-only"> (opens a new tab)</span>
                  </a>
                </span>
              </li>
              <li>
                <span>Press Create Private API Key and choose Full Access</span>
              </li>
              <li>
                <span>Copy the key and paste it here</span>
              </li>
            </ol>
          </section>
          <SetupForm
            action={connectSetupKlaviyo}
            label={problem ? 'Reconnect' : 'Connect Klaviyo'}
            keepOnError={false}
            fields={[
              {
                name: 'apiKey',
                label: 'Private API key',
                type: 'password',
                autoComplete: 'off',
                spellCheck: false,
                required: true
              }
            ]}
          />
          <p className="type-caption text-[var(--stone)]">
            {view.keyCheck === 'live'
              ? 'We check the key with Klaviyo, then keep it encrypted. GROS makes drafts. Nothing is sent without you.'
              : 'Sample mode: we check the key’s format only and keep a masked hint.'}
          </p>
        </>
      )}
    </>
  )
}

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

/**
 * Offers (POP-OFFER-202): the limits and what a new visitor gets, on the
 * form Brand uses. Everyone but the owner sees what was chosen.
 */
export function DiscountStep({ view }: { view: SetupView }) {
  const shop = view.shop
  return (
    <>
      <Title text="What can GROS offer shoppers?" />
      <p className={styles.intro}>
        Say it once here. Every popup and its welcome email follow it.
      </p>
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
        ) : following.length ? (
          <ButtonLink href={setupPath()} label="Continue" size="focus" />
        ) : (
          <ActionButton
            action={skipRivals}
            label="Skip for now"
            kind="outline"
            size="focus"
          />
        )}
      </ActionAnswers>
    </>
  )
}

export function FooterStep({
  view,
  footer
}: {
  view: SetupView
  footer: FooterBrandView | null
}) {
  return (
    <>
      <Title text="Your email footer" />
      <p className={styles.intro}>Every email ends with the one you choose.</p>
      {footer ? (
        <FooterPicker view={footer} owner={view.owner} from="setup" />
      ) : (
        <p className="type-body text-[var(--stone)]">
          Your footers could not be read just now. Open this page again in a
          minute.
        </p>
      )}
      {view.owner ? null : <OwnerOnly />}
    </>
  )
}

/**
 * The finish, once no step is left. While Brand still waits for the website
 * to be read, Finish is not offered (it needs the brand confirmed, here and
 * in the database): the owner is told when it comes, and Home is the way on.
 */
export function FinishStep({ view }: { view: SetupView }) {
  const waiting = !!view.flow?.steps.some((s) => s.waiting)
  return (
    <>
      <Title text={waiting ? 'Almost ready' : 'GROS is ready'} />
      <p className={styles.intro}>
        {waiting
          ? 'We’ll ask you to confirm your brand once your website is read.'
          : 'It knows your brand, your shoppers and what you are fine with giving.'}
      </p>
      <div className={styles.card}>
        <Facts
          items={[
            ['Store', view.brand?.domain || 'Not saved'],
            ['Klaviyo', view.klaviyo?.accountLabel ?? 'Connected']
          ]}
        />
      </div>
      {view.shop?.plan ? <WhoGetsWhat view={view.shop} /> : null}
      {!view.owner ? (
        <OwnerOnly />
      ) : waiting ? (
        <ButtonLink href="/home" label="Open Home" size="focus" />
      ) : (
        <section className={styles.next} aria-labelledby="setup-next">
          <h2 id="setup-next" className="type-heading">
            Where do you want to start?
          </h2>
          <ActionAnswers>
            <div className={styles.starts}>
              <div className={styles.start} data-main="true">
                <Gift size={28} aria-hidden="true" />
                <h3>Your first popup</h3>
                <p>It gives each shopper the offer you just chose.</p>
                <ActionButton
                  action={finishSetup}
                  label="Make my popup"
                  fields={{ next: 'popup' }}
                />
              </div>
              <div className={styles.start}>
                <CalendarDays size={28} aria-hidden="true" />
                <h3>Your email plan</h3>
                <p>The campaigns GROS would send for you this month.</p>
                <ActionButton
                  action={finishSetup}
                  label="See my plan"
                  kind="outline"
                  fields={{ next: 'plan' }}
                />
              </div>
            </div>
            <ActionButton
              action={finishSetup}
              label="Just take me Home"
              kind="quiet"
            />
          </ActionAnswers>
        </section>
      )}
    </>
  )
}
