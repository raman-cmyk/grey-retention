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
  Gallery,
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
  assistant
}: {
  view: Ready
  angles: { approved: number; waiting: number } | null
  assistant: string
}) {
  const { known, owner, book } = view
  const { winners } = splitProducts(known.products)
  const images = allImages(known)
  const editable = owner && !working(view.rewrite)
  const facts = (key: 'positioning' | 'voice' | 'prohibitions') =>
    view.views
      .map((v) => v.facts?.[key])
      .find((v) => v)
      ?.trim() ?? ''
  const groups = groupedFacts(known.facts).filter((g) => g.facts.length)
  const also = book ? groups.filter((g) => !inBook.includes(g.key)) : groups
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

      <div className="grid grid-cols-2 gap-[var(--space-5)] max-lg:grid-cols-1">
        <Section title="Look" action={edit(brandTabHref('look'), 'Look')}>
          {known.colors.length ? (
            <Swatches colors={known.colors.slice(0, 6)} />
          ) : (
            <Quiet>No colors yet.</Quiet>
          )}
          <p className="type-body">
            {known.fonts.length ? (
              known.fonts
                .slice(0, 3)
                .map((f) => `${f.use}: ${f.family}`)
                .join(', ')
            ) : (
              <span className="text-[var(--stone)]">No fonts found yet.</span>
            )}
          </p>
        </Section>
        <Section title="Voice" action={edit(editSectionHref('tone'), 'Voice')}>
          <Rules label="Do" words={facts('voice')} />
          <Rules label="Don’t" words={facts('prohibitions')} />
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
            <Quiet>
              Nothing sure yet, so {assistant} says nothing about it.
            </Quiet>
          )}
          {book && editable ? (
            <FactsForm
              texts={book.factTexts}
              version={book.version}
              corner="Edit: Shipping and returns"
            />
          ) : null}
        </Section>
        <Section title="Offers" action={edit(brandTabHref('offers'), 'Offers')}>
          <p className="type-body">
            {known.maxDiscount === null
              ? 'No discount limit yet.'
              : known.maxDiscount === 0
                ? 'No discounts.'
                : `Never more than ${known.maxDiscount}% off.`}
          </p>
          <p className="type-body break-words">
            {known.codes.length ? (
              known.codes
                .slice(0, 4)
                .map((c) => `${c.code} · ${c.percent}% off`)
                .join(', ')
            ) : (
              <span className="text-[var(--stone)]">No active codes.</span>
            )}
          </p>
        </Section>
      </div>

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

      {angles ? (
        <Section
          title="Angles"
          action={
            <EditLink
              href="/brand/angles"
              label={
                owner && angles.waiting ? 'Approve your angles' : 'Open angles'
              }
            />
          }
        >
          <p className="type-body">
            {angles.approved
              ? `${angles.approved} ${angles.approved === 1 ? 'angle' : 'angles'} approved: the reasons to buy ${assistant} may use.`
              : angles.waiting
                ? `${assistant} found ${angles.waiting} ${angles.waiting === 1 ? 'reason' : 'reasons'} to buy in your past emails and ads. It uses only the ones you approve.`
                : `Angles are the reasons to buy. ${assistant} can learn them from your ads.`}
          </p>
        </Section>
      ) : null}

      <div className="grid grid-cols-2 gap-[var(--space-5)] max-lg:grid-cols-1">
        <Section
          title="Best sellers"
          action={
            <EditLink href={brandTabHref('products')} label="All products" />
          }
        >
          {winners.length ? (
            <ul className="flex flex-col gap-[var(--space-4)]">
              {winners.slice(0, 5).map((p) => (
                <li
                  key={p.id}
                  className="grid grid-cols-[48px_minmax(0,1fr)_auto] items-center gap-[var(--space-4)]"
                >
                  <span className="block size-12 overflow-hidden rounded-[var(--radius-sm)] bg-[var(--mist)]">
                    {p.image ? (
                      <Picture image={{ url: p.image, alt: '' }} />
                    ) : null}
                  </span>
                  <span className="type-body-strong truncate">{p.title}</span>
                  <span className="type-body text-[var(--stone)] tabular-nums">
                    {number(p.sold90)} sold
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Quiet>
              {known.catalog
                ? 'No product sold in the last 90 days.'
                : 'They come from Klaviyo once it is connected.'}
            </Quiet>
          )}
        </Section>
        <Section
          title="Images"
          action={
            <EditLink
              href={brandTabHref('images')}
              label={
                images.length
                  ? `All ${number(images.length)} images`
                  : 'Open images'
              }
            />
          }
        >
          {images.length ? (
            <Gallery images={images.slice(0, 8)} columns={4} />
          ) : (
            <Quiet>No images found yet.</Quiet>
          )}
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

/** Rules line by line, as the owner wrote them. */
function Rules({ label, words }: { label: string; words: string }) {
  const lines = words
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  return (
    <div className="flex flex-col gap-[var(--space-1)]">
      <p className="type-label text-[var(--stone)]">{label}</p>
      {lines.length ? (
        <ul className="flex flex-col gap-[var(--space-1)]">
          {lines.map((line, i) => (
            <li key={i} className="type-body break-words">
              {line}
            </li>
          ))}
        </ul>
      ) : (
        <Quiet>Not written yet.</Quiet>
      )}
    </div>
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
