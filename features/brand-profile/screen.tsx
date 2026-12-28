import type { Route } from 'next'
import { AddImages } from '@/features/assets/add-images'
import type { ReactNode } from 'react'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Card, Tile } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import { AppPage, defaultAssistant } from '@/components/gros/nav'
import { NavigationLink } from '@/components/gros/navigation-link'
import { Status } from '@/components/gros/status'
import { ErrorState } from '@/components/gros/states'
import { brandAction } from '@/features/brand/actions'
import {
  formatBrandDate,
  formatBrandDateTime,
  relativeTime
} from '@/lib/brand-time'
import { futureIso } from '@/lib/time'
import {
  allImages,
  groupedFacts,
  sourceName,
  splitProducts,
  type Known,
  type KnownFact,
  type KnownImage,
  type KnownProduct
} from './known'
import { checkBrandNowAction } from './check-now-action'
import { OfferInventory } from './offer-inventory'
import { brandOfferInventory } from './offers'
import type { Freshness, SourceFreshness } from './freshness'
import type { Mismatch } from './mismatch'
import type {
  BrandHistoryEvent,
  BrandPageView,
  BrandVersion,
  PermittedOffer
} from './page-model'
import { OffersPage } from '@/features/offers/offers-page'
import offerStyles from '@/features/offers/offers.module.css'
import type { OffersView } from '@/features/offers/page'
import { ProfileSections } from './section-cards'
import { kindWords, type PhotoCheck } from '@/features/photo-tags/tags'
import { photoUse, photoViewWords } from '@/features/photo-tags/labels'
import { brandTabHref, brandTabs, type BrandTab } from './tabs'

/**
 * Brand (UI-BRAND), a main GROS page at `/brand`. UI-BRAND-4 (the owner's
 * redesign): the page shows everything GROS has saved about the brand, and
 * nothing the owner has to fill in is open on it. Overview is the brand at
 * a glance and every fact in words; Products is the Klaviyo catalog with
 * units sold, winners first; Images is every picture GROS may use; Look is
 * the logo, colors and fonts read from the website; Voice is the profile's
 * six sections; Offers is the discount codes and offers GROS knows. One
 * grid for every card: a 200 px label column and the values beside it, so
 * every part lines up. Desktop first (no phone layout). Every button calls
 * the existing server action, which checks the owner again.
 */
export const brandHref = '/brand' as const
export const brandBookHref = '/brand/book' as const
/** Where the owner approves his brand (the line under the tabs). */
export const brandVersionHref = '/brand#version' as const
/** Brand assets: the owner's own uploads. */
export const brandAssetsHref = '/brand/assets' as const

/** A plain control on the GROS tokens (BRAND.md has no select or text box). */
export const controlClass =
  'type-body w-full rounded-[var(--radius-md)] border-2 border-transparent bg-[var(--mist)] px-[var(--space-4)] text-[var(--ink)] focus:border-[var(--forest)] focus:bg-[var(--white)] focus:outline-none'

type Ready = Extract<BrandPageView, { state: 'ready' }>

/* ───────────── the page's few shared pieces: one grid everywhere ───────────── */

/** A card: its title on the left, one quiet line on the right, then the body. */
function Section({
  title,
  note,
  id,
  children
}: {
  title: string
  note?: ReactNode
  id?: string
  children: ReactNode
}) {
  return (
    <div id={id} className="h-full scroll-mt-[var(--space-6)]">
      <Card label={title} className="h-full">
        <div className="flex flex-col gap-[var(--space-6)]">
          <div className="flex items-baseline justify-between gap-[var(--space-6)]">
            <h2 className="type-heading">{title}</h2>
            {note ? (
              <p className="type-caption text-right text-[var(--stone)]">
                {note}
              </p>
            ) : null}
          </div>
          {children}
        </div>
      </Card>
    </div>
  )
}

/** Label on the left (200 px), value on the right: the page's one grid. */
function Rows({ children }: { children: ReactNode }) {
  return (
    <dl className="grid grid-cols-[200px_minmax(0,1fr)] gap-x-[var(--space-8)] gap-y-[var(--space-6)]">
      {children}
    </dl>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="type-label pt-[2px] text-[var(--stone)]">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  )
}

const Quiet = ({ children }: { children: ReactNode }) => (
  <p className="type-body text-[var(--stone)]">{children}</p>
)

const linkClass = 'type-body-strong text-[var(--forest)] underline'

/** A picture from the brand's own store, drawn as it is (never resized by us). */
function Picture({
  image,
  className
}: {
  image: KnownImage
  className?: string
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- the store's own address, shown as saved
    <img
      src={image.url}
      alt={image.alt ?? ''}
      title={image.alt ?? undefined}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      className={className ?? 'size-full object-cover'}
    />
  )
}

/** Square pictures in even columns. */
function Gallery({
  images,
  columns = 6,
  productLabels = false
}: {
  images: readonly KnownImage[]
  columns?: 4 | 6
  productLabels?: boolean
}) {
  return (
    <ul
      className={
        columns === 4
          ? 'grid grid-cols-4 gap-[var(--space-3)]'
          : 'grid grid-cols-6 gap-[var(--space-3)]'
      }
    >
      {images.map((image) => (
        <li key={image.url}>
          <div className="aspect-square overflow-hidden rounded-[var(--radius-md)] bg-[var(--mist)]">
            <Picture
              image={image}
              className={productLabels ? 'size-full object-contain' : undefined}
            />
          </div>
          {productLabels ? <ProductPhotoCaption image={image} /> : null}
        </li>
      ))}
    </ul>
  )
}

function ProductPhotoCaption({ image }: { image: KnownImage }) {
  const label = image.photoLabel
  const states = {
    email_or_reference: 'Ready for email',
    reference_only: 'Artwork reference',
    not_product_artwork: 'Packaging unavailable'
  }
  return (
    <div className="mt-[var(--space-2)]">
      <p className="type-caption break-words">{image.alt ?? 'Product photo'}</p>
      {label ? (
        <details>
          <summary className="type-caption cursor-pointer text-[var(--stone)]">
            {photoViewWords[label.view]} · {states[photoUse(label)]}
          </summary>
          <p className="type-caption">{label.description}</p>
          {label.packagingText.length ? (
            <p className="type-caption">
              Package text · {label.packagingText.join(' · ')}
            </p>
          ) : null}
          {label.promotionalWords.length ? (
            <p className="type-caption">
              Callouts · {label.promotionalWords.join(' · ')}
            </p>
          ) : null}
        </details>
      ) : (
        <p className="type-caption text-[var(--stone)]">
          {image.photoCheckFailed
            ? 'Visual review needed'
            : 'Waiting for a visual label'}
        </p>
      )}
    </div>
  )
}

/** The page's parts as links: the one shown is marked, in words too. */
function Tabs({ current }: { current: BrandTab }) {
  return (
    <nav
      aria-label="Brand sections"
      className="flex flex-wrap gap-x-[var(--space-8)] gap-y-[var(--space-2)] px-[var(--space-2)]"
    >
      {brandTabs.map((t) => (
        <NavigationLink
          key={t.key}
          href={brandTabHref(t.key) as Route}
          aria-current={t.key === current ? 'page' : undefined}
          className={
            t.key === current
              ? 'type-body-strong border-b-2 border-[var(--forest)] py-[var(--space-2)] text-[var(--ink)]'
              : 'type-body border-b-2 border-transparent py-[var(--space-2)] text-[var(--stone)] hover:text-[var(--ink)]'
          }
        >
          {t.label}
        </NavigationLink>
      ))}
      <NavigationLink
        href={'/brand/needs' as Route}
        className="type-body border-b-2 border-transparent py-[var(--space-2)] text-[var(--stone)] hover:text-[var(--ink)]"
      >
        What GROS needs
      </NavigationLink>
    </nav>
  )
}

export function BrandScreen({
  view,
  tab = 'overview',
  offers = null,
  editing = false,
  angles = null,
  assistant = defaultAssistant
}: {
  view: BrandPageView
  /** The part shown (`/brand?tab=…`). */
  tab?: BrandTab
  /** What the owner confirmed shoppers get (the Offers part). */
  offers?: OffersView | null
  /** The Offers part is open to change (`&edit=1`). */
  editing?: boolean
  /** ANGLE-001: angles approved and waiting; null when unknown. */
  angles?: { approved: number; waiting: number } | null
  assistant?: string
}) {
  return (
    <AppPage
      current="brand"
      title="Brand"
      assistant={assistant}
      // The offers cards are mist, on the canvas's white page.
      {...(tab === 'offers' && offers ? { surface: 'white' as const } : {})}
    >
      {view.state === 'error' ? (
        <ErrorState
          title="Brand did not open"
          reason={view.reason}
          action={<ButtonLink href={brandHref} label="Try again" />}
        />
      ) : (
        <>
          <Tabs current={tab} />
          <ApproveLine
            brand={view.brand}
            owner={view.owner}
            assistant={assistant}
          />
          <MismatchCard mismatches={view.mismatches} owner={view.owner} />
          <Unread parts={view.known.unread} />
          {tab === 'overview' ? (
            <>
              {angles ? (
                <AnglesLine
                  angles={angles}
                  owner={view.owner}
                  assistant={assistant}
                />
              ) : null}
              <Overview view={view} assistant={assistant} />
            </>
          ) : null}
          {tab === 'products' ? (
            <Products known={view.known} timezone={view.timezone} />
          ) : null}
          {tab === 'images' ? (
            <Images known={view.known} assistant={assistant} />
          ) : null}
          {tab === 'look' ? <Look known={view.known} /> : null}
          {tab === 'profile' ? (
            <>
              <ProfileSections
                views={view.views}
                owner={view.owner}
                products={view.products}
                assistant={assistant}
              />
              <HistoryCard history={view.history} timezone={view.timezone} />
            </>
          ) : null}
          {tab === 'offers' && offers ? (
            <>
              <OffersPage
                view={offers}
                canEdit={view.owner}
                editing={editing}
              />
              {editing && view.owner ? null : (
                <details className={offerStyles.more}>
                  <summary>Offers GROS found and planned</summary>
                  <Offers view={view} assistant={assistant} />
                </details>
              )}
            </>
          ) : tab === 'offers' ? (
            <Offers view={view} assistant={assistant} />
          ) : null}
        </>
      )}
    </AppPage>
  )
}

/** The way to Angles, and what waits there (ANGLE-001). */
function AnglesLine({
  angles,
  owner,
  assistant
}: {
  angles: { approved: number; waiting: number }
  owner: boolean
  assistant: string
}) {
  const waits = owner && !angles.approved && angles.waiting > 0
  return (
    <Card label="Angles">
      <div className="flex items-center justify-between gap-[var(--space-6)]">
        <p className="type-body">
          {angles.approved
            ? `${angles.approved} ${angles.approved === 1 ? 'angle' : 'angles'} approved: the reasons to buy ${assistant} may use.`
            : angles.waiting
              ? `${assistant} found reasons to buy in your past emails and ads. It uses only the ones you approve.`
              : `Angles are the reasons to buy. ${assistant} can learn them from your ads.`}
        </p>
        <div className="shrink-0">
          <ButtonLink
            href="/brand/angles"
            label={waits ? 'Approve your angles' : 'Open angles'}
            kind={waits ? 'main' : 'outline'}
          />
        </div>
      </div>
    </Card>
  )
}

/** Parts of the brand that could not be read just now (never "nothing found"). */
function Unread({ parts }: { parts: readonly string[] }) {
  if (!parts.length) return null
  return (
    <p role="status" className="type-body px-[var(--space-2)]">
      Some of your brand could not be read just now ({parts.join(', ')}).
      Nothing was changed. Open this page again in a minute.
    </p>
  )
}

/**
 * The owner's approval of exactly the version shown (`approve_brand` with
 * its revision: a version changed in another window is refused, never
 * approved blind). One line under the tabs, and only while something
 * waits: an approved brand shows nothing.
 */
export function ApproveLine({
  brand,
  owner,
  assistant
}: {
  brand: BrandVersion | null
  owner: boolean
  assistant: string
}) {
  if (!brand || brand.approvedRevision === brand.revision) return null
  return (
    <div id="version" className="scroll-mt-[var(--space-6)]">
      <Card label="Approve your brand">
        <ActionAnswers>
          <div className="flex items-center justify-between gap-[var(--space-6)]">
            <p className="type-body">
              {brand.approvedRevision === null
                ? `${assistant} plans and writes only from a brand you approved. Check Voice, then approve.`
                : `Your brand details changed. Drafts and planning wait until you approve version ${brand.revision}.`}
              {owner ? '' : ' Only the workspace owner can approve the brand.'}
            </p>
            {owner ? (
              <div className="shrink-0">
                <ActionButton
                  action={brandAction}
                  label={`Approve brand v${brand.revision}`}
                  fields={{
                    kind: 'approve',
                    revision: String(brand.revision)
                  }}
                />
              </div>
            ) : null}
          </div>
        </ActionAnswers>
      </Card>
    </div>
  )
}

/** When the profile does not look like the connected Klaviyo or the catalog. */
export function MismatchCard({
  mismatches,
  owner
}: {
  mismatches: Mismatch[]
  owner: boolean
}) {
  if (!mismatches.length) return null
  return (
    <Section title="Check your brand">
      <div className="flex flex-col items-start gap-[var(--space-3)]">
        <Status kind="needs_you" />
        {mismatches.map((m) => (
          <p key={m.message} className="type-body break-words">
            {m.message}
          </p>
        ))}
        <Quiet>
          {owner
            ? 'Fix the brand identity under Voice, or check the Klaviyo account on Settings. If both are right, you can ignore this.'
            : 'Ask the workspace owner to check the brand identity.'}
        </Quiet>
        {owner ? (
          <ButtonLink
            href="/settings#klaviyo"
            label="Check Klaviyo"
            kind="outline"
          />
        ) : null}
      </div>
    </Section>
  )
}

/* ─────────────────────────────── Overview ─────────────────────────────── */

const number = (n: number) => new Intl.NumberFormat('en-US').format(n)

function LogoBox({
  url,
  dark = false
}: {
  url: string | null
  dark?: boolean
}) {
  return (
    <div
      className={`flex h-[88px] w-[200px] shrink-0 items-center justify-center rounded-[var(--radius-md)] p-[var(--space-4)] ${
        dark ? 'bg-[var(--ink)]' : 'bg-[var(--mist)]'
      }`}
    >
      {url ? (
        <Picture
          image={{ url, alt: 'Logo' }}
          className="max-h-full max-w-full object-contain"
        />
      ) : (
        <span
          className={`type-caption ${dark ? 'text-[var(--white)]' : 'text-[var(--stone)]'}`}
        >
          No logo found
        </span>
      )}
    </div>
  )
}

function Swatches({ colors }: { colors: readonly string[] }) {
  if (!colors.length) return <Quiet>No colors found yet.</Quiet>
  return (
    <ul className="flex flex-wrap gap-[var(--space-4)]">
      {colors.map((c) => (
        <li key={c} className="flex items-center gap-[var(--space-2)]">
          <span
            aria-hidden
            className="size-8 rounded-[var(--radius-sm)] border border-[var(--mist)]"
            style={{ backgroundColor: c }}
          />
          <span className="type-body">{c.toUpperCase()}</span>
        </li>
      ))}
    </ul>
  )
}

function FactList({ facts }: { facts: readonly KnownFact[] }) {
  const first = facts.slice(0, 8)
  const rest = facts.slice(8)
  const line = (f: KnownFact, i: number) => (
    <li key={i} className="type-body break-words">
      {f.statement}
      <span className="type-caption text-[var(--stone)]">
        {' '}
        · {sourceName(f.source)}
      </span>
    </li>
  )
  return (
    <div className="flex flex-col gap-[var(--space-2)]">
      <ul className="flex flex-col gap-[var(--space-2)]">{first.map(line)}</ul>
      {rest.length ? (
        <details>
          <summary className={`${linkClass} cursor-pointer`}>
            Show {rest.length} more
          </summary>
          <ul className="mt-[var(--space-2)] flex flex-col gap-[var(--space-2)]">
            {rest.map(line)}
          </ul>
        </details>
      ) : null}
    </div>
  )
}

function Overview({ view, assistant }: { view: Ready; assistant: string }) {
  const { known } = view
  const { winners } = splitProducts(known.products)
  const images = allImages(known)
  const groups = groupedFacts(known.facts)
  return (
    <>
      <Card label="Your brand">
        <div className="flex flex-col gap-[var(--space-6)]">
          <div className="flex items-center gap-[var(--space-6)]">
            <LogoBox url={known.logo.onLight} />
            <div className="flex min-w-0 flex-col gap-[var(--space-1)]">
              <h2 className="type-title break-words">
                {view.name || 'Your brand'}
              </h2>
              <p className="type-body text-[var(--stone)]">
                {view.domain || 'No website saved yet'}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-4 gap-[var(--space-4)]">
            <Tile label="Products" value={number(known.products.length)} />
            <Tile label="Sold in 90 days" value={number(winners.length)} />
            <Tile label="Images" value={number(images.length)} />
            <Tile label="Facts found" value={number(known.facts.length)} />
          </div>
        </div>
      </Card>

      <Section
        title={`What ${assistant} knows`}
        note="Read from your website, Klaviyo, reviews and ads. Nothing here is typed by you."
      >
        <Rows>
          {groups.map((g) => (
            <Row key={g.key} label={g.label}>
              {g.facts.length ? (
                <FactList facts={g.facts} />
              ) : (
                <Quiet>Nothing found yet.</Quiet>
              )}
            </Row>
          ))}
        </Rows>
      </Section>

      <FreshnessCard
        freshness={view.freshness}
        owner={view.owner}
        timezone={view.timezone}
        assistant={assistant}
      />

      <div className="grid grid-cols-2 gap-[var(--space-5)]">
        <Section
          title="Best sellers"
          note={
            <NavigationLink
              href={brandTabHref('products') as Route}
              className={linkClass}
            >
              All products
            </NavigationLink>
          }
        >
          {winners.length ? (
            <ul className="flex flex-col gap-[var(--space-4)]">
              {winners.slice(0, 5).map((p) => (
                <li
                  key={p.id}
                  className="grid grid-cols-[48px_minmax(0,1fr)_auto] items-center gap-[var(--space-4)]"
                >
                  <Thumb product={p} />
                  <span className="type-body-strong truncate">{p.title}</span>
                  <span className="type-body text-[var(--stone)] tabular-nums">
                    {number(p.sold90)} sold
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Quiet>{noProducts(known)}</Quiet>
          )}
        </Section>
        <Section
          title="Images"
          note={
            <NavigationLink
              href={brandTabHref('images') as Route}
              className={linkClass}
            >
              {images.length ? `All ${number(images.length)} images` : 'Images'}
            </NavigationLink>
          }
        >
          {images.length ? (
            <Gallery images={images.slice(0, 8)} columns={4} />
          ) : (
            <Quiet>No images found yet.</Quiet>
          )}
        </Section>
      </div>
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
  assistant,
  now = new Date()
}: {
  freshness: Freshness | null
  owner: boolean
  timezone: string
  assistant: string
  now?: Date
}) {
  return (
    <Section
      title="Kept up to date"
      note={`${assistant} reads your brand weekly. Refresh anytime below.`}
    >
      <ActionAnswers>
        {freshness ? (
          <Rows>
            {freshness.sources.map((s) => (
              <Row key={s.key} label={s.label}>
                <p
                  className={
                    s.state === 'checked' || s.state === 'checking'
                      ? 'type-body'
                      : 'type-body text-[var(--stone)]'
                  }
                >
                  {sourceLine(s, timezone, now)}
                </p>
                {owner && s.key === 'ads' && s.state === 'never' ? (
                  <a
                    href="/settings?section=connections#meta-ads"
                    className="type-caption text-[var(--forest)] underline"
                  >
                    Connect your Meta ad account
                  </a>
                ) : null}
              </Row>
            ))}
            <Row label="Latest change">
              {freshness.change ? (
                <div className="flex flex-col gap-[var(--space-2)]">
                  <p className="type-caption text-[var(--stone)]">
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
              ) : (
                <Quiet>No changes found since the first read.</Quiet>
              )}
            </Row>
            {owner ? (
              <Row label="Refresh">
                <ActionButton
                  action={checkBrandNowAction}
                  label="Refresh brand"
                  kind="outline"
                />
              </Row>
            ) : null}
          </Rows>
        ) : (
          <Quiet>
            We could not read when your brand was last checked. Open this page
            again in a minute.
          </Quiet>
        )}
      </ActionAnswers>
    </Section>
  )
}

/* ─────────────────────────────── Products ─────────────────────────────── */

function noProducts(known: Known) {
  return known.catalog
    ? 'Your Klaviyo catalog was read and has no products yet.'
    : 'No products yet. They come from Klaviyo by themselves once it is connected: you never add one here.'
}

function Thumb({ product }: { product: KnownProduct }) {
  return (
    <span className="block size-12 overflow-hidden rounded-[var(--radius-sm)] bg-[var(--mist)]">
      {product.image ? (
        <Picture image={{ url: product.image, alt: '' }} />
      ) : null}
    </span>
  )
}

const cell = 'type-body py-[var(--space-3)] align-middle'
const head = 'type-label pb-[var(--space-3)] text-[var(--stone)] font-normal'

function ProductTable({
  products,
  label
}: {
  products: readonly KnownProduct[]
  label: string
}) {
  return (
    <table aria-label={label} className="w-full table-fixed border-collapse">
      <colgroup>
        <col className="w-[64px]" />
        <col />
        <col className="w-[120px]" />
        <col className="w-[130px]" />
        <col className="w-[130px]" />
        <col className="w-[110px]" />
      </colgroup>
      <thead>
        <tr>
          <th scope="col" className={head}>
            <span className="sr-only">Picture</span>
          </th>
          <th scope="col" className={`${head} text-left`}>
            Product
          </th>
          <th scope="col" className={`${head} text-right`}>
            Price
          </th>
          <th scope="col" className={`${head} text-right`}>
            Sold, 30 days
          </th>
          <th scope="col" className={`${head} text-right`}>
            Sold, 90 days
          </th>
          <th scope="col" className={`${head} text-right`}>
            In stock
          </th>
        </tr>
      </thead>
      <tbody>
        {products.map((p) => (
          <tr key={p.id}>
            <td className={cell}>
              <Thumb product={p} />
            </td>
            <td className={`${cell} pr-[var(--space-6)]`}>
              <p className="type-body-strong truncate">{p.title}</p>
              <p className="type-caption truncate text-[var(--stone)]">
                {[
                  p.rank ? `Best seller ${p.rank}` : '',
                  p.newArrival ? 'New' : '',
                  p.hiddenReason ? 'Not used in emails' : ''
                ]
                  .filter(Boolean)
                  .join(' · ') || ' '}
              </p>
            </td>
            <td className={`${cell} text-right tabular-nums`}>{p.price}</td>
            <td className={`${cell} text-right tabular-nums`}>
              {number(p.sold30)}
            </td>
            <td className={`${cell} text-right tabular-nums`}>
              {number(p.sold90)}
            </td>
            <td
              className={`${cell} text-right tabular-nums ${p.stock === null ? 'text-[var(--stone)]' : ''}`}
            >
              {p.stock === null ? 'Unknown' : number(p.stock)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Products({ known, timezone }: { known: Known; timezone: string }) {
  const { winners, quiet } = splitProducts(known.products)
  const synced = known.catalog
    ? `${!known.catalog.live ? 'Sample catalog' : known.catalog.store ? 'Synced from Shopify' : 'Synced from Klaviyo'} · ${formatBrandDateTime(known.catalog.syncedAt, timezone) ?? 'time unknown'}`
    : 'Not synced yet'
  return (
    <>
      <Section title="Winning products" note={synced}>
        {winners.length ? (
          <ProductTable products={winners} label="Winning products" />
        ) : (
          <Quiet>
            {known.products.length
              ? 'No product sold in the last 90 days.'
              : noProducts(known)}
          </Quiet>
        )}
      </Section>
      {quiet.length ? (
        <Section
          title="No sales in 90 days"
          note={`${number(quiet.length)} ${quiet.length === 1 ? 'product' : 'products'} · not pushed in emails first`}
        >
          <ProductTable products={quiet} label="Products with no sales" />
        </Section>
      ) : null}
    </>
  )
}

/* ──────────────────────────────── Images ──────────────────────────────── */

function Images({ known, assistant }: { known: Known; assistant: string }) {
  const parts = [
    {
      title: 'Product photos',
      productLabels: true,
      images: known.images.product,
      none: 'No product photos found yet.'
    },
    {
      title: 'Lifestyle photos',
      images: known.images.lifestyle,
      none: 'No lifestyle photos found on your website yet.'
    },
    {
      title: 'Customer photos',
      images: known.images.customer,
      none: 'No photos from customer reviews found yet.'
    }
  ]
  const count = (n: number) => `${number(n)} ${n === 1 ? 'image' : 'images'}`
  return (
    <>
      <div className="flex justify-end px-[var(--space-2)]">
        <AddImages />
      </div>
      <PhotoCheckSection
        check={known.photoCheck ?? null}
        assistant={assistant}
      />
      {known.images.own?.length ? (
        <Section title="Your images">
          <Gallery images={known.images.own} />
        </Section>
      ) : null}
      {parts.map((part) => (
        <Section
          key={part.title}
          title={part.title}
          note={count(part.images.length)}
        >
          {part.images.length ? (
            <Gallery
              images={part.images}
              columns={part.productLabels ? 4 : 6}
              productLabels={part.productLabels}
            />
          ) : (
            <Quiet>{part.none}</Quiet>
          )}
        </Section>
      ))}
      <Cutouts known={known} assistant={assistant} count={count} />
      <p className="type-body px-[var(--space-2)] text-[var(--stone)]">
        {assistant} finds these on your website, in your product catalog and in
        reviews.{' '}
        <NavigationLink href={brandAssetsHref} className={linkClass}>
          Your own uploads
        </NavigationLink>
      </p>
    </>
  )
}

/**
 * PHOTO-TAG-001: what GROS saw in the brand's photos, and which kinds of
 * photo the library is missing, so emails never have to force a product
 * photo into a slot made for people, or crop a photo with words on it.
 */
function PhotoCheckSection({
  check,
  assistant
}: {
  check: PhotoCheck | null
  assistant: string
}) {
  if (!check) return null
  const note = [
    `${number(check.tagged)} checked`,
    check.waiting ? `${number(check.waiting)} waiting` : '',
    check.failed ? `${number(check.failed)} could not be read` : ''
  ]
    .filter(Boolean)
    .join(' · ')
  if (!check.tagged)
    return (
      <Section title="Photo check" note={note} id="photo-check">
        <Quiet>
          {check.waiting
            ? `${assistant} is looking at your photos one by one. What it finds shows here within the hour.`
            : `${assistant} looks at every photo once your Klaviyo catalog is synced.`}
        </Quiet>
      </Section>
    )
  return (
    <Section title="Photo check" note={note} id="photo-check">
      <Rows>
        <Row label="What we found">
          <ul className="flex flex-wrap gap-x-[var(--space-6)] gap-y-[var(--space-2)]">
            {check.counts.map((c) => (
              <li key={c.kind} className="type-body">
                <span className="type-body-strong">{number(c.count)}</span>{' '}
                {kindWords[c.kind].toLowerCase()}
              </li>
            ))}
          </ul>
        </Row>
        <Row label="Words on photos">
          <p className="type-body">
            {check.withText
              ? `${number(check.withText)} ${check.withText === 1 ? 'photo has' : 'photos have'} words or badges on it. Emails show ${check.withText === 1 ? 'it' : 'them'} whole, never cropped into a circle or a banner.`
              : 'None of your photos has words on it.'}
          </p>
        </Row>
        <Row label="Missing">
          {check.missing.length ? (
            <ul className="flex flex-col gap-[var(--space-3)]">
              {check.missing.map((m) => (
                <li key={m.need} className="type-body">
                  <span className="type-body-strong">{m.need}</span>
                  <span className="text-[var(--stone)]">
                    {' '}
                    · {number(m.have)} of {number(m.want)}
                  </span>
                  <br />
                  <span className="text-[var(--stone)]">{m.why}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="type-body">
              Nothing. Your library has every kind of photo emails need.
            </p>
          )}
        </Row>
      </Rows>
      {check.missing.length ? (
        <p className="type-body text-[var(--stone)]">
          Add photos like these to your website’s product pages. {assistant}{' '}
          finds them on its next check and uses them in the next emails.
        </p>
      ) : null}
    </Section>
  )
}

/**
 * IMG-CUT-001: the products cut out of their photos (see-through PNGs),
 * each shown whole on mist. Says plainly how many photos still wait and
 * how many gave no cut-out.
 */
function Cutouts({
  known,
  assistant,
  count
}: {
  known: Known
  assistant: string
  count: (n: number) => string
}) {
  const { images, waiting, failed } = known.cutouts
  const note = [
    count(images.length),
    waiting ? `${number(waiting)} waiting` : '',
    failed ? `${number(failed)} with no product to cut out` : ''
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <Section title="Cut-outs" note={note} id="cutouts">
      {images.length ? (
        <ul className="grid grid-cols-6 gap-[var(--space-3)]">
          {images.map((image) => (
            <li
              key={image.url}
              className="aspect-square overflow-hidden rounded-[var(--radius-md)] bg-[var(--mist)] p-[var(--space-3)]"
            >
              <Picture image={image} className="size-full object-contain" />
            </li>
          ))}
        </ul>
      ) : (
        <Quiet>
          {waiting
            ? `${assistant} is cutting your products out of their photos. The first ones show here within the hour.`
            : `No cut-outs yet. ${assistant} cuts each product out of its photo by itself, once your Klaviyo catalog is synced.`}
        </Quiet>
      )}
    </Section>
  )
}

/* ───────────────────────────────── Look ───────────────────────────────── */

function Look({ known }: { known: Known }) {
  return (
    <Section
      title="Look"
      note="Read from your website. Nothing to upload."
      id="look"
    >
      <Rows>
        <Row label="Logo">
          <div className="flex gap-[var(--space-4)]">
            <LogoBox url={known.logo.onLight} />
            <LogoBox url={known.logo.onDark} dark />
          </div>
        </Row>
        <Row label="Colors">
          <Swatches colors={known.colors} />
        </Row>
        <Row label="Fonts">
          {known.fonts.length ? (
            <ul className="flex flex-col gap-[var(--space-2)]">
              {known.fonts.map((f) => (
                <li key={f.family} className="type-body">
                  <span className="type-body-strong">{f.family}</span>
                  <span className="text-[var(--stone)]"> · {f.use}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Quiet>No fonts found yet.</Quiet>
          )}
        </Row>
      </Rows>
    </Section>
  )
}

/* ──────────────────────────────── Offers ──────────────────────────────── */

const offerKinds: Record<string, string> = {
  evergreen: 'Always on',
  discount: 'Discount',
  sitewide: 'Sitewide offer'
}

function Offers({ view }: { view: Ready; assistant: string }) {
  const { known, timezone } = view
  return (
    <Section title="Offers" id="offers">
      <OfferInventory
        inventory={
          known.offerInventory ?? brandOfferInventory(known.facts, null)
        }
      />
      <Rows>
        <Row label="Biggest discount">
          <p className="type-body">
            {known.maxDiscount === null ? (
              <span className="text-[var(--stone)]">Not set. </span>
            ) : (
              <span className="type-body-strong">
                {known.maxDiscount}% off.{' '}
              </span>
            )}
            {view.owner ? (
              <NavigationLink href="/settings" className={linkClass}>
                Change in Settings
              </NavigationLink>
            ) : null}
          </p>
        </Row>
        <Row label="Discount codes">
          {known.codes.length ? (
            <ul className="flex flex-col gap-[var(--space-2)]">
              {known.codes.map((c) => (
                <li
                  key={c.code}
                  className="grid grid-cols-[200px_100px_minmax(0,1fr)] gap-[var(--space-4)]"
                >
                  <span className="type-body-strong truncate">{c.code}</span>
                  <span className="type-body tabular-nums">
                    {c.percent}% off
                  </span>
                  <span className="type-body text-[var(--stone)]">
                    {c.expiresAt
                      ? `Until ${formatBrandDate(c.expiresAt, timezone) ?? 'unknown'}`
                      : 'No end date'}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Quiet>No active codes.</Quiet>
          )}
        </Row>
        <Row label="Planned offers">
          <PlannedOffers
            offers={view.offers}
            owner={view.owner}
            timezone={timezone}
          />
        </Row>
      </Rows>
    </Section>
  )
}

function PlannedOffers({
  offers,
  owner,
  timezone
}: {
  offers: PermittedOffer[]
  owner: boolean
  timezone: string
}) {
  return (
    <div className="flex flex-col gap-[var(--space-4)]">
      {offers.length ? (
        <ul className="flex flex-col gap-[var(--space-3)]">
          {offers.map((o) => (
            <li key={o.id} className="flex flex-col gap-[var(--space-1)]">
              <span className="type-body-strong break-words">{o.label}</span>
              <span className="type-body break-words text-[var(--stone)]">
                {[
                  offerKinds[o.kind] ?? o.kind,
                  o.depthPercent ? `Up to ${o.depthPercent}% off` : '',
                  `Until ${formatBrandDate(o.endsAt, timezone) ?? 'unknown'}`,
                  o.conditions
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <Quiet>None.</Quiet>
      )}
      {owner ? (
        <details>
          <summary className={`${linkClass} cursor-pointer`}>
            Add an offer
          </summary>
          <div className="mt-[var(--space-4)]">
            <OfferForm />
          </div>
        </details>
      ) : null}
    </div>
  )
}

function OfferForm() {
  return (
    <ActionAnswers>
      <ActionButton
        action={brandAction}
        label="Save offer"
        fields={{ kind: 'offer' }}
      >
        <div className="grid grid-cols-2 gap-[var(--space-4)]">
          <Field label="Offer name" name="label" required maxLength={200} />
          <div className="flex flex-col gap-[var(--space-2)]">
            <label
              htmlFor="offer-kind"
              className="gros-field-label text-[var(--ink)]"
            >
              Offer type
            </label>
            <select
              id="offer-kind"
              name="offer_kind"
              className={`${controlClass} min-h-[var(--control-lg)]`}
            >
              {Object.entries(offerKinds).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <Field
            label="Biggest discount in percent"
            name="depth_percent"
            type="number"
            min={0}
            max={100}
            defaultValue={0}
          />
          <Field
            label="Starts (UTC)"
            name="starts_at"
            defaultValue={new Date().toISOString()}
            required
          />
          <Field
            label="Ends (UTC)"
            name="ends_at"
            defaultValue={futureIso(30)}
            required
          />
        </div>
        <div className="flex flex-col gap-[var(--space-2)]">
          <label
            htmlFor="offer-conditions"
            className="gros-field-label text-[var(--ink)]"
          >
            Offer conditions
          </label>
          <textarea
            id="offer-conditions"
            name="conditions"
            required
            rows={2}
            maxLength={2000}
            className={`${controlClass} py-[var(--space-3)]`}
          />
        </div>
      </ActionButton>
    </ActionAnswers>
  )
}

/* ─────────────────────────────── History ──────────────────────────────── */

const eventWords: Record<string, string> = {
  owner_approved: 'Approved by the owner',
  facts_corrected: 'Brand details changed'
}

function HistoryCard({
  history,
  timezone
}: {
  history: BrandHistoryEvent[] | null
  timezone: string
}) {
  return (
    <Section title="Changes">
      {history === null ? (
        <Quiet>
          The history could not be read just now. Open this page again in a
          minute.
        </Quiet>
      ) : history.length === 0 ? (
        <Quiet>No changes yet.</Quiet>
      ) : (
        <ul className="flex flex-col gap-[var(--space-3)]">
          {history.map((e) => (
            <li
              key={e.id}
              className="grid grid-cols-[200px_minmax(0,1fr)_auto] gap-x-[var(--space-8)]"
            >
              <span className="type-label pt-[2px] text-[var(--stone)]">
                Version {e.revision}
              </span>
              <span className="type-body">
                {eventWords[e.action] ?? e.action.replaceAll('_', ' ')}
              </span>
              <span className="type-body text-[var(--stone)]">
                {formatBrandDateTime(e.at, timezone) ?? ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}
