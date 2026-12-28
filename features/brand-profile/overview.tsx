import type { Route } from 'next'
import type { ReactNode } from 'react'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { brandAction } from '@/features/brand/actions'
import { Swatches } from '@/features/brand-look/editors'
import { mayFix, needsSummary, type Need } from '@/features/needs/registry'
import {
  formatBrandDate,
  formatBrandDateTime,
  relativeTime
} from '@/lib/brand-time'
import { CorrectionsList, FactsForm, SeenGroups } from './book-corrections'
import { RewriteCard, working } from './book-screen'
import { checkBrandNowAction } from './check-now-action'
import type { Freshness, SourceFreshness } from './freshness'
import {
  allImages,
  groupedFacts,
  sourceName,
  splitProducts,
  type FactGroupKey,
  type KnownFact
} from './known'
import type { BrandPageView } from './page-model'
import {
  EditLink,
  LogoBox,
  needsHref,
  number,
  Picture,
  Quiet,
  Row,
  Rows,
  Section
} from './parts'
import { brandTabHref, editSectionHref } from './tabs'

type Ready = Extract<BrandPageView, { state: 'ready' }>

/* ─────────────────────────────── Needs you ─────────────────────────────── */

const maxWaiting = 4

/**
 * The one place on Brand for what waits for the owner (UI-BRAND-6): his
 * approval of exactly the version shown (a version changed in another
 * window is refused, never approved blind), a brand that looks like another
 * one, and what GROS needs from him. Nothing waits: nothing shows.
 */
export function NeedsYou({
  view,
  needs,
  assistant,
  overview
}: {
  view: Ready
  needs: readonly Need[] | null
  assistant: string
  /** Overview shows everything; the other tabs only what stops emails. */
  overview: boolean
}) {
  const { brand, owner } = view
  const waits = brand !== null && brand.approvedRevision !== brand.revision
  const mismatches = overview ? view.mismatches : []
  const open =
    overview && owner
      ? needsSummary(needs ?? []).left.filter(
          (n) => n.state === 'needs_you' && n.fix && mayFix(n, 'owner')
        )
      : []
  if (!waits && !mismatches.length && !open.length) return null
  const shown = open.slice(0, maxWaiting)
  // One main button in the card: the first thing that waits.
  const mainAt = waits ? 'version' : (mismatches[0]?.message ?? shown[0]?.key)
  const kind = (key: string) => (key === mainAt ? 'main' : 'outline')
  return (
    <Card label="Needs you">
      <div className="flex flex-col gap-[var(--space-5)]">
        <div className="flex items-baseline justify-between gap-[var(--space-6)]">
          <h2 className="type-heading">Needs you</h2>
          {open.length > shown.length ? (
            <EditLink
              href={needsHref}
              of="What GROS needs"
              label={`See all ${open.length}`}
            />
          ) : null}
        </div>
        <ul className="flex flex-col gap-[var(--space-5)]">
          {waits ? (
            <Waiting
              id="version"
              title="Approve your brand"
              detail={[
                `${assistant} writes only from a brand you approved. New emails wait until then.`,
                owner ? '' : 'Only the workspace owner can approve the brand.'
              ]
                .filter(Boolean)
                .join(' ')}
            >
              {owner ? (
                <ActionAnswers>
                  <ActionButton
                    action={brandAction}
                    label="Approve brand"
                    size="row"
                    kind={kind('version')}
                    fields={{
                      kind: 'approve',
                      revision: String(brand.revision)
                    }}
                  />
                </ActionAnswers>
              ) : null}
            </Waiting>
          ) : null}
          {mismatches.map((m) => (
            <Waiting
              key={m.message}
              title="Is this the right store?"
              detail={
                owner
                  ? m.message
                  : `${m.message} Ask the workspace owner to check.`
              }
            >
              {owner ? (
                <div className="flex gap-[var(--space-2)]">
                  <ButtonLink
                    href={editSectionHref('identity') as Route}
                    label="Edit brand"
                    size="row"
                    kind={kind(m.message)}
                  />
                  <ButtonLink
                    href="/settings#klaviyo"
                    label="Check Klaviyo"
                    size="row"
                    kind="outline"
                  />
                </div>
              ) : null}
            </Waiting>
          ))}
          {shown.map((n) => (
            <Waiting key={n.key} title={n.label} detail={n.detail}>
              <ButtonLink
                href={n.fix!.href}
                label={n.fix!.label}
                spoken={`${n.fix!.label}: ${n.label}`}
                size="row"
                kind={kind(n.key)}
              />
            </Waiting>
          ))}
        </ul>
      </div>
    </Card>
  )
}

function Waiting({
  id,
  title,
  detail,
  children
}: {
  id?: string
  title: string
  detail: string
  children: ReactNode
}) {
  return (
    <li
      id={id}
      className="flex scroll-mt-[var(--space-12)] items-center justify-between gap-[var(--space-6)]"
    >
      <div className="flex min-w-0 flex-col gap-[var(--space-1)]">
        <p className="type-body-strong">{title}</p>
        <p className="type-body break-words text-[var(--stone)]">{detail}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </li>
  )
}

/* ─────────────────────────────── Overview ─────────────────────────────── */

function FactLines({ facts }: { facts: readonly KnownFact[] }) {
  return (
    <ul className="flex flex-col gap-[var(--space-2)]">
      {facts.map((f, i) => (
        <li key={i} className="type-body break-words">
          {f.statement}
          <span className="type-caption text-[var(--stone)]">
            {' '}
            · {sourceName(f.source)}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Fact groups the owner edits as lines of the book, not shown twice. */
const inBook: readonly FactGroupKey[] = [
  'sell',
  'voice',
  'customers',
  'shipping'
]

export function Overview({
  view,
  angles,
  children
}: {
  view: Ready
  angles: { approved: number; waiting: number } | null
  /** The sample email, beside the brand at a glance. */
  children?: ReactNode
}) {
  const { known, owner } = view
  const { winners } = splitProducts(known.products)
  const images = allImages(known)
  const facts = (key: 'positioning' | 'voice' | 'prohibitions') =>
    view.views
      .map((v) => v.facts?.[key])
      .find((v) => v)
      ?.trim() ?? ''
  const edit = (href: string, of: string) =>
    owner ? <EditLink href={href} of={of} /> : null
  return (
    <>
      <Card label="Your brand">
        <div className="flex items-start gap-[var(--space-8)]">
          <LogoBox url={known.logo.onLight} className="h-[112px] w-[220px]" />
          <div className="flex min-w-0 flex-1 flex-col gap-[var(--space-2)]">
            <h2 className="type-title break-words">
              {view.name || 'Your brand'}
            </h2>
            <p className="type-body text-[var(--stone)]">
              {view.domain || 'No website saved yet'}
            </p>
            {facts('positioning') ? (
              <p className="type-body max-w-[760px] break-words whitespace-pre-wrap">
                {facts('positioning')}
              </p>
            ) : null}
          </div>
          {edit(editSectionHref('identity'), 'Your brand')}
        </div>
      </Card>

      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] items-start gap-[var(--space-5)] max-xl:grid-cols-1">
        {children}
        <Section title="At a glance">
          <ul className="flex flex-col">
            <Glance label="Voice" href={brandTabHref('voice')}>
              {firstLine(facts('voice')) || (
                <span className="text-[var(--stone)]">Not written yet</span>
              )}
            </Glance>
            <Glance label="Look" href={brandTabHref('look')}>
              {known.colors.length ? (
                <Swatches colors={known.colors.slice(0, 5)} />
              ) : (
                <span className="text-[var(--stone)]">No colors yet</span>
              )}
            </Glance>
            <Glance label="Products" href={brandTabHref('products')}>
              {known.products.length ? (
                <>
                  {winners.slice(0, 3).map((p) => (
                    <span
                      key={p.id}
                      className="block size-[44px] shrink-0 overflow-hidden rounded-[var(--radius-sm)] bg-[var(--mist)]"
                    >
                      {p.image ? (
                        <Picture image={{ url: p.image, alt: '' }} />
                      ) : null}
                    </span>
                  ))}
                  {number(known.products.length)}{' '}
                  {known.products.length === 1 ? 'product' : 'products'}
                </>
              ) : (
                <span className="text-[var(--stone)]">
                  {known.catalog
                    ? 'No products in Klaviyo yet'
                    : 'They come from Klaviyo once it is connected'}
                </span>
              )}
            </Glance>
            <Glance label="Photos" href={brandTabHref('photos')}>
              {images.length ? (
                `${number(images.length)} ${images.length === 1 ? 'photo' : 'photos'}`
              ) : (
                <span className="text-[var(--stone)]">None found yet</span>
              )}
            </Glance>
            <Glance label="Offers" href={brandTabHref('offers')}>
              {known.maxDiscount === null ? (
                <span className="text-[var(--stone)]">No limit set yet</span>
              ) : known.maxDiscount === 0 ? (
                'No discounts'
              ) : (
                `Never above ${known.maxDiscount}% off`
              )}
            </Glance>
            {angles ? (
              <Glance label="Angles" href={brandTabHref('angles')}>
                {angles.approved || angles.waiting ? (
                  [
                    angles.approved ? `${angles.approved} in use` : '',
                    angles.waiting ? `${angles.waiting} new to check` : ''
                  ]
                    .filter(Boolean)
                    .join(', ')
                ) : (
                  <span className="text-[var(--stone)]">None found yet</span>
                )}
              </Glance>
            ) : null}
          </ul>
        </Section>
      </div>

      <FreshnessCard
        freshness={view.freshness}
        owner={owner}
        timezone={view.timezone}
      />
    </>
  )
}

/** One line of the brand at a glance: what it is now, and the way in. */
function Glance({
  label,
  href,
  children
}: {
  label: string
  href: string
  children: ReactNode
}) {
  return (
    <li className="grid min-h-[64px] grid-cols-[120px_minmax(0,1fr)_auto] items-center gap-[var(--space-4)] border-t border-[var(--line)] py-[var(--space-2)] first:border-t-0">
      <span className="type-label text-[var(--stone)]">{label}</span>
      <span className="type-body-strong flex min-w-0 flex-wrap items-center gap-[var(--space-2)] break-words">
        {children}
      </span>
      <EditLink href={href} of={label} label="Open" />
    </li>
  )
}

const firstLine = (words: string) =>
  words
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean) ?? ''

/**
 * About the brand (UI-BRAND-8): every line GROS knows, each one his to
 * change, and where it came from.
 */
export function AboutFacts({
  view,
  assistant
}: {
  view: Ready
  assistant: string
}) {
  const { known, owner, book } = view
  const editable = owner && !working(view.rewrite)
  const groups = groupedFacts(known.facts).filter((g) => g.facts.length)
  const also = book ? groups.filter((g) => !inBook.includes(g.key)) : groups
  return (
    <>
      {view.rewrite ? <RewriteCard state={view.rewrite} owner={owner} /> : null}
      <Section
        title={`What ${assistant} knows`}
        id="knows"
        note={book && editable ? 'Change or add any line' : undefined}
      >
        {book && (book.seen.length || editable) ? (
          <SeenGroups
            groups={book.seen}
            version={book.version}
            editable={editable}
            compact
          />
        ) : null}
        {also.length ? (
          <Rows>
            {also.map((g) => (
              <Row key={g.key} label={g.label}>
                <FactLines facts={g.facts} />
              </Row>
            ))}
          </Rows>
        ) : book && (book.seen.length || editable) ? null : (
          <Quiet>
            Nothing read yet. {assistant} fills this in from your website,
            Klaviyo and reviews.
          </Quiet>
        )}
        {book?.corrections.length ? (
          <details>
            <summary className="type-body-strong cursor-pointer text-[var(--forest)] underline">
              Your corrections
            </summary>
            <div className="mt-[var(--space-5)]">
              <CorrectionsList
                corrections={book.corrections}
                version={book.version}
                editable={editable}
                assistant={assistant}
              />
            </div>
          </details>
        ) : null}
        {book && groups.length > also.length ? (
          <details>
            <summary className="type-body-strong cursor-pointer text-[var(--forest)] underline">
              See where each line came from
            </summary>
            <div className="mt-[var(--space-5)]">
              <Rows>
                {groups
                  .filter((g) => inBook.includes(g.key))
                  .map((g) => (
                    <Row key={g.key} label={g.label}>
                      <FactLines facts={g.facts} />
                    </Row>
                  ))}
              </Rows>
            </div>
          </details>
        ) : null}
      </Section>
      <Section title="Shipping and returns" id="facts">
        {book?.facts.length ? (
          <ul className="flex flex-col gap-[var(--space-2)]">
            {book.facts.map((f) => (
              <li key={f.text} className="type-body break-words">
                {f.text}
              </li>
            ))}
          </ul>
        ) : (
          <Quiet>Nothing sure yet, so {assistant} says nothing about it.</Quiet>
        )}
        {book && editable ? (
          <FactsForm
            texts={book.factTexts}
            version={book.version}
            corner="Edit: Shipping and returns"
          />
        ) : null}
      </Section>
    </>
  )
}

/* ───────────────────────────── Up to date ───────────────────────────── */

/** One source's line: when it was read, or that it is being read. */
function sourceLine(source: SourceFreshness, timezone: string, now: Date) {
  const ago = (at: string) =>
    relativeTime(at, now) ?? formatBrandDate(at, timezone) ?? 'earlier'
  if (source.state === 'checking')
    return source.at
      ? `Checking now. Last checked ${ago(source.at)}.`
      : 'Checking now.'
  if (source.state === 'failed')
    return `Could not read it ${ago(source.at)}. It is read again next week.`
  if (source.state === 'checked') return `Checked ${ago(source.at)}`
  return 'Not read yet'
}

/**
 * BRAND-FRESH-001: when GROS last read each source, the newest change it
 * found, and the owner's manual refresh. Every source is read weekly.
 */
export function FreshnessCard({
  freshness,
  owner,
  timezone,
  now = new Date()
}: {
  freshness: Freshness | null
  owner: boolean
  timezone: string
  now?: Date
}) {
  return (
    <Section title="Kept up to date" note="Read again every week">
      {freshness ? (
        <>
          <dl className="grid grid-cols-5 gap-[var(--space-5)] max-lg:grid-cols-2">
            {freshness.sources.map((s) => (
              <div key={s.key} className="flex flex-col gap-[var(--space-1)]">
                <dt className="type-label text-[var(--stone)]">{s.label}</dt>
                <dd className="type-body">{sourceLine(s, timezone, now)}</dd>
                {owner && s.key === 'ads' && s.state === 'never' ? (
                  <dd>
                    <a
                      href="/settings?section=connections#meta-ads"
                      className="type-caption text-[var(--forest)] underline"
                    >
                      Connect your Meta ad account
                    </a>
                  </dd>
                ) : null}
              </div>
            ))}
          </dl>
          {freshness.change ? (
            <div className="flex flex-col gap-[var(--space-1)]">
              <p className="type-label text-[var(--stone)]">
                Latest change ·{' '}
                {formatBrandDateTime(freshness.change.at, timezone)}
              </p>
              <ul className="flex flex-col gap-[var(--space-1)]">
                {freshness.change.lines.map((line) => (
                  <li key={line} className="type-body break-words">
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      ) : (
        <Quiet>
          We could not read when your brand was last checked. Open this page
          again in a minute.
        </Quiet>
      )}
      {owner && freshness ? (
        <ActionButton
          action={checkBrandNowAction}
          label="Refresh brand"
          kind="outline"
          size="row"
        />
      ) : null}
    </Section>
  )
}
