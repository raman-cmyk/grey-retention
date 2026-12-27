import { Store } from 'lucide-react'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { ListRow, RowList } from '@/components/gros/list-row'
import { OffersForm } from '@/features/offers/offers-form'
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
        Bring your products and email history together.
      </p>
      {working && k ? (
        <>
          <Facts
            items={[
              ['Account', k.accountLabel ?? 'Sample account'],
              ['Key', k.keyHint ?? 'Saved']
            ]}
          />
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
              ? 'We check the key with Klaviyo, then keep it encrypted.'
              : 'Sample mode: we check the key’s format only and keep a masked hint.'}
          </p>
        </>
      )}
    </>
  )
}

function Thumb({ icon: Icon }: { icon: typeof Store }) {
  return (
    <span
      aria-hidden
      className="gros-thumb flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--mist)] text-[var(--stone)]"
    >
      <Icon size={18} strokeWidth={2} />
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
        Confirm it once. Every popup stays inside it.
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
      <p className={styles.intro}>Choose the brands you want to learn from.</p>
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
              <RowList label="Brands you follow">
                {following.map((label) => (
                  <ListRow
                    key={label}
                    thumbnail={<Thumb icon={Store} />}
                    title={label}
                    details={['Following']}
                    end={null}
                  />
                ))}
              </RowList>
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
                <RowList label="Brands like yours">
                  {rivals.suggestions.map((s) => (
                    <ListRow
                      key={s.captureId}
                      thumbnail={<Thumb icon={Store} />}
                      title={s.name}
                      details={[s.domain, s.reason]}
                      end={
                        view.owner ? (
                          <div className="flex flex-wrap gap-[var(--space-2)]">
                            {s.followable && room ? (
                              <ActionButton
                                action={followSuggestion}
                                label="Follow"
                                spokenLabel={s.name}
                                kind="outline"
                                size="row"
                                fields={{ domain: s.domain }}
                              />
                            ) : null}
                            <ActionButton
                              action={hideRival}
                              label="Hide"
                              spokenLabel={s.name}
                              kind="quiet"
                              size="row"
                              fields={{ capture: s.captureId }}
                            />
                          </div>
                        ) : null
                      }
                    />
                  ))}
                </RowList>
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

/**
 * The finish, once no step is left. While Brand still waits for the website
 * to be read, Finish is not offered (it needs the brand confirmed, here and
 * in the database): the owner is told when it comes, and Home is the way on.
 */
export function FinishStep({ view }: { view: SetupView }) {
  const waiting = !!view.flow?.steps.some((s) => s.waiting)
  return (
    <>
      <Title text={waiting ? 'Almost ready' : 'Ready to plan'} />
      <Facts
        items={[
          ['Store', view.brand?.domain || 'Not saved'],
          ['Klaviyo', view.klaviyo?.accountLabel ?? 'Connected'],
          ['New visitors get', newVisitorWords(view)]
        ]}
      />
      {waiting ? (
        <p className="type-body text-[var(--stone)]">
          We’ll ask you to confirm your brand once your website is read.
        </p>
      ) : null}
      {!view.owner ? (
        <OwnerOnly />
      ) : waiting ? (
        <ButtonLink href="/home" label="Open Home" size="focus" />
      ) : (
        <ActionButton action={finishSetup} label="Finish setup" size="focus" />
      )}
    </>
  )
}
