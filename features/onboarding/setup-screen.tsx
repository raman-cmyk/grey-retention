import { Gift, Palette, Quote } from 'lucide-react'
import { ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Progress, type ProgressStep } from '@/components/gros/progress'
import type { FooterBrandView } from '@/features/brand-footer/data'
import { KeepFresh } from '@/features/strategy/refresh'
import type { SetupView } from './flow'
import { maxBrandWords, maxWebsite, type SetupPlace } from './flow-model'
import type { StepKey, StepState } from './progress'
import { confirmBrand, readStoreAgain, saveStore } from './setup-actions'
import { SetupError } from './setup-error'
import { SetupForm } from './setup-form'
import { Facts, OwnerOnly, setupPath, Title } from './setup-parts'
import type { SetupRivals } from './rivals'
import { KeepLast, KeepShown } from './setup-keep'
import {
  DiscountStep,
  FinishStep,
  FooterStep,
  KlaviyoStep,
  RivalsStep
} from './setup-steps'
import { StepFocus } from './setup-title'
import { SetupFrame } from './setup-frame'
import { SetupActivity } from './setup-activity'
import styles from './setup.module.css'

/**
 * Onboarding (UI-ONBb) on the GROS focused shell: the lime panel shows the
 * six steps, each done or not by its own record (a done step before Now
 * links back; a step ahead never does), the right side the step that is
 * open, with one title and one main button. Only the owner gets the
 * buttons; staff see where setup is.
 */
export function SetupScreen({
  view,
  place,
  rivals = null,
  footer = null
}: {
  view: SetupView
  place: SetupPlace
  /** The Rivals step's read, when it is open. */
  rivals?: SetupRivals | null
  /** The Footer step's read, when it is open. */
  footer?: FooterBrandView | null
}) {
  const flow = view.flow
  if (!flow)
    return (
      <SetupFrame>
        <SetupError
          title="Setup did not open"
          reason={
            view.state === 'demo'
              ? 'Nothing is kept in the demo. Sign in to set up your store.'
              : 'We could not read your setup just now. What you saved is safe.'
          }
          action={<ButtonLink href={setupPath()} label="Try again" />}
        />
      </SetupFrame>
    )
  const shown = flow.steps.findIndex((s) => s.key === place)
  return (
    <SetupFrame
      wide={place === 'discount' && view.owner}
      current={flow.current}
      shown={shown === -1 ? undefined : shown}
      domain={
        place === 'store' || place === 'finish' ? null : view.brand?.domain
      }
      steps={flow.steps.map((s, i) => ({
        name: s.name,
        done: s.done,
        // Brand waits while the website is read; it opens like a done step.
        waiting: s.waiting ? 'Reading your website' : undefined,
        href:
          (s.done || s.waiting) && i < flow.current
            ? setupPath(s.key)
            : undefined
      }))}
    >
      <StepFocus step={place}>
        {place === 'store' ? (
          <StoreStep view={view} />
        ) : place === 'brand' ? (
          <BrandStep view={view} />
        ) : place === 'klaviyo' ? (
          <KlaviyoStep view={view} />
        ) : place === 'discount' ? (
          <DiscountStep view={view} />
        ) : place === 'footer' ? (
          <FooterStep view={view} footer={footer} />
        ) : place === 'rivals' ? (
          <RivalsStep view={view} rivals={rivals} />
        ) : (
          <FinishStep view={view} />
        )}
      </StepFocus>
    </SetupFrame>
  )
}

/** What the readers read from the store's own public pages. */
const reads = [
  { name: 'Your look', words: 'Logo, colors and fonts', icon: Palette },
  { name: 'Your words', words: 'Reviews and the ads you run', icon: Quote },
  { name: 'Your offers', words: 'What you already give', icon: Gift }
] as const

function StoreStep({ view }: { view: SetupView }) {
  return (
    <>
      <Title text="Your store" />
      <p className={styles.intro}>
        GROS reads your store once, so you don’t have to explain it.
      </p>
      {view.owner ? (
        <SetupForm
          action={saveStore}
          label="Save store"
          fields={[
            {
              name: 'name',
              label: 'Store name',
              defaultValue: view.brand?.name || view.workspaceName,
              autoComplete: 'organization',
              maxLength: 120,
              required: true
            },
            {
              name: 'website',
              label: 'Website',
              defaultValue: view.brand?.domain ?? '',
              inputMode: 'url',
              autoComplete: 'url',
              spellCheck: false,
              maxLength: maxWebsite,
              required: true
            }
          ]}
        />
      ) : null}
      <section className={styles.card} aria-labelledby="setup-reads">
        <h2 id="setup-reads">What GROS looks at</h2>
        <ul className={styles.reads}>
          {reads.map(({ name, words, icon: Icon }) => (
            <li key={name}>
              <span aria-hidden="true">
                <Icon size={20} strokeWidth={2} />
              </span>
              <strong>{name}</strong>
              <p>{words}</p>
            </li>
          ))}
        </ul>
      </section>
      {view.owner ? null : (
        <>
          <Facts
            items={[
              ['Store name', view.brand?.name || 'Not saved yet'],
              ['Website', view.brand?.domain || 'Not saved yet']
            ]}
          />
          <OwnerOnly />
        </>
      )}
    </>
  )
}

/** The readers' rows in plain words: running, then done. */
const readerWords: Partial<Record<StepKey, [string, string]>> = {
  site: ['Reading your website', 'Read your website'],
  ads: ['Reading your ads', 'Read your ads'],
  reviews: ['Reading your reviews', 'Read your reviews'],
  catalog: ['Reading your products', 'Read your products'],
  history: ['Reading what you sent in Klaviyo', 'Read what you sent in Klaviyo']
}
const skippedWords: Partial<Record<StepKey, string>> = {
  ads: 'No ads to read',
  reviews: 'No reviews to read'
}
/** A website reader with no read of the website saved now, and what it is. */
const unreadWords: Partial<Record<StepKey, [string, 'it' | 'them']>> = {
  site: ['Your website is not read yet', 'it'],
  ads: ['Your ads are not read yet', 'them'],
  reviews: ['Your reviews are not read yet', 'them']
}
/** Where each reader reads, for its reason. */
const sourceWords: Partial<Record<StepKey, string>> = {
  site: 'Your website',
  ads: 'The ad library',
  reviews: 'Your reviews',
  catalog: 'Klaviyo',
  history: 'Klaviyo'
}
const readerState: Record<StepState, ProgressStep['state']> = {
  not_started: 'next',
  waiting: 'next',
  working: 'now',
  needs_you: 'now',
  done: 'done',
  skipped: 'done',
  failed: 'failed'
}

/** Why a read failed, from its failure class, in the owner's words. */
export function readerReason(key: StepKey, failure?: string): string {
  const source = sourceWords[key] ?? 'The source'
  if (failure === 'auth')
    return key === 'catalog' || key === 'history'
      ? 'Klaviyo refused the key. Reconnect Klaviyo, then try again.'
      : `${source} refused us. Try again later.`
  if (failure === 'rate_limit')
    return `${source} asked us to slow down. Try again in a few minutes.`
  if (failure === 'transient')
    return `${source} did not answer. Try again in a minute.`
  return `${source} could not be read. Try again.`
}

/**
 * The readers as Progress rows: the website's three always, the Klaviyo
 * ones once started. A website reader with no read of the website saved
 * now (never read, or only an old website's: ONB-SITEa) says it is not
 * read yet: a row with the one Try again for the owner (staff have none,
 * so they are told only the owner can start it), and never an alert, as
 * it is no error.
 */
export function readerSteps(view: SetupView): ProgressStep[] {
  return (view.reading?.steps ?? []).flatMap((s): ProgressStep[] => {
    const words = readerWords[s.key]
    if (!words) return []
    const unread = unreadWords[s.key]
    if (s.state === 'not_started') {
      if (!unread) return []
      const [text, what] = unread
      return [
        {
          text,
          state: 'failed',
          notice: true,
          reason: view.owner
            ? `Press Try again to read ${what}.`
            : `Only the workspace owner can start reading ${what}.`
        }
      ]
    }
    const state = readerState[s.state]
    return [
      {
        text:
          s.state === 'skipped'
            ? (skippedWords[s.key] ?? words[1])
            : state === 'done'
              ? words[1]
              : state === 'failed'
                ? `${words[0]} stopped`
                : words[0],
        state,
        reason: state === 'failed' ? readerReason(s.key, s.failure) : undefined
      }
    ]
  })
}

function BrandStep({ view }: { view: SetupView }) {
  const steps = readerSteps(view)
  const found = view.found
  const running = steps.some((s) => s.state === 'now' || s.state === 'next')
  const keyRefused = !!view.reading?.steps.some(
    (step) =>
      (step.key === 'catalog' || step.key === 'history') &&
      step.state === 'failed' &&
      step.failure === 'auth'
  )
  // Confirm brand only once the website was read (or its read failed):
  // never while it waits or reads.
  const site = view.reading?.steps.find((s) => s.key === 'site')?.state
  const siteReading = site === 'waiting' || site === 'working'
  const active = view.reading?.steps.find(
    (step) =>
      ['site', 'ads', 'reviews', 'catalog', 'history'].includes(step.key) &&
      step.state === 'working'
  )
  const queued =
    !active &&
    view.reading?.steps.some(
      (step) =>
        ['site', 'ads', 'reviews', 'catalog', 'history'].includes(step.key) &&
        step.state === 'waiting'
    )
  const activeSource: Partial<Record<StepKey, string>> = {
    site: 'Getting to know your storefront',
    ads: 'Working through your public ads',
    reviews: 'Listening to your customers',
    catalog: 'Getting to know your products',
    history: 'Studying your email history'
  }
  return (
    <>
      <Title text="Your brand" />
      {active || queued ? (
        <SetupActivity
          working={!!active}
          source={
            active
              ? activeSource[active.key]!
              : 'Your brand reads are waiting to start'
          }
        />
      ) : (
        <p className={styles.intro}>
          Here is what GROS found. Everything it makes for you starts from this.
        </p>
      )}
      {steps.some((s) => s.state !== 'done') ? (
        <div className={styles.readerDetails}>
          <Progress
            title="Reading your store"
            steps={steps}
            retry={
              view.owner ? (
                <>
                  {/* AUD-FIX-003: a refused Klaviyo key is fixed on the
                      Klaviyo step; reading again with it cannot help. */}
                  {keyRefused ? (
                    <ButtonLink
                      href={setupPath('klaviyo')}
                      label="Reconnect Klaviyo"
                      kind="outline"
                    />
                  ) : null}
                  <ActionButton
                    action={readStoreAgain}
                    label="Try again"
                    kind="outline"
                    size="row"
                  />
                </>
              ) : undefined
            }
          />
        </div>
      ) : null}
      {running ? <KeepFresh /> : null}
      <KeepLast
        fallback={
          <p className="type-body text-[var(--stone)]">
            What we found could not be read just now. Open setup again in a
            minute.
          </p>
        }
      >
        {found ? (
          <dl className={styles.found}>
            <div>
              <dt>Name</dt>
              <dd className={styles.foundName}>
                {view.brand?.name || 'Not found'}
              </dd>
            </div>
            <div>
              <dt>Logo</dt>
              <dd>
                {found.logo ? (
                  // eslint-disable-next-line @next/next/no-img-element -- the logo the Site reader kept, shown as is
                  <img
                    src={found.logo}
                    alt={`${view.brand?.name ?? 'Your'} logo`}
                    className="max-h-[var(--control-md)] max-w-full object-contain"
                  />
                ) : (
                  'Not found'
                )}
              </dd>
            </div>
            <div data-wide="true">
              <dt>Colors</dt>
              <dd>
                <Swatches colors={found.colors} />
              </dd>
            </div>
            <div>
              <dt>Fonts</dt>
              <dd>
                {found.fonts.length ? found.fonts.join(', ') : 'Not found'}
              </dd>
            </div>
            <div>
              <dt>Products</dt>
              <dd>
                {found.products.length
                  ? found.products.join(', ')
                  : found.catalogRead
                    ? 'No products found in Klaviyo yet.'
                    : 'Read from Klaviyo next'}
              </dd>
            </div>
          </dl>
        ) : null}
      </KeepLast>
      {!view.owner ? (
        <OwnerOnly />
      ) : (
        <>
          {siteReading ? <ReadingWebsite view={view} /> : null}
          <KeepShown show={!!found && !siteReading}>
            <SetupForm
              action={confirmBrand}
              label="Confirm brand"
              hidden={{ site: view.brand?.domain ?? '' }}
              fields={[
                {
                  name: 'voice',
                  label: 'How should your emails sound? (optional)',
                  defaultValue: view.brand?.voice ?? '',
                  autoComplete: 'off',
                  maxLength: maxBrandWords
                },
                {
                  name: 'prohibitions',
                  label: 'Anything we should avoid? (optional)',
                  defaultValue: view.brand?.prohibitions ?? '',
                  autoComplete: 'off',
                  maxLength: maxBrandWords
                }
              ]}
            />
          </KeepShown>
        </>
      )}
    </>
  )
}

/**
 * While the website is read (it can take hours: the readers run a few
 * times a day), Brand waits and the owner goes on: one main button to the
 * step that is Now, or Home when nothing else is left. He confirms the
 * brand once it was read (VISION section 5).
 */
function ReadingWebsite({ view }: { view: SetupView }) {
  const next = view.flow?.steps[view.flow.current]
  return (
    <>
      <p className="type-body text-[var(--stone)]">
        Keep going while we read your website. You can confirm your brand when
        it’s ready.
      </p>
      {next ? (
        <ButtonLink
          href={setupPath(next.key)}
          label={`Go on to ${next.name}`}
          size="focus"
        />
      ) : (
        <ButtonLink href="/home" label="Open Home" size="focus" />
      )}
    </>
  )
}

/**
 * The store's own colors, only inside these swatches (BRAND rule 11),
 * each with its code in words.
 */
function Swatches({ colors }: { colors: string[] }) {
  if (!colors.length) return 'Not found'
  return (
    <span className={styles.swatches}>
      {colors.map((color) => (
        <span key={color}>
          <span aria-hidden style={{ backgroundColor: color }} />
          {color.toUpperCase()}
        </span>
      ))}
    </span>
  )
}
