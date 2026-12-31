import { copyStyle, pickedVoice } from '@/features/copy-styles/styles'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Field } from '@/components/gros/input'
import { defaultAssistant } from '@/components/gros/nav'
import { NavigationLink } from '@/components/gros/navigation-link'
import { ErrorState } from '@/components/gros/states'
import { AddImages } from '@/features/assets/add-images'
import { brandAction } from '@/features/brand/actions'
import { RulePanels } from '@/features/brand-rules/panels'
import type { OwnerRule } from '@/features/brand-rules/words'
import type { Need } from '@/features/needs/registry'
import { NeedsContent } from '@/features/needs/screen'
import { OffersPage } from '@/features/offers/offers-page'
import offerStyles from '@/features/offers/offers.module.css'
import type { OffersView } from '@/features/offers/page'
import { photoUse, photoViewWords } from '@/features/photo-tags/labels'
import { kindWords, type PhotoCheck } from '@/features/photo-tags/tags'
import { formatBrandDate, formatBrandDateTime } from '@/lib/brand-time'
import { futureIso } from '@/lib/time'
import type { Route } from 'next'
import type { ReactNode } from 'react'
import {
  splitProducts,
  type Known,
  type KnownImage,
  type KnownProduct
} from './known'
import { BrandFrame, type BrandMenuView } from './frame'
import { HashRoute } from './hash-route'
import { Look } from './look'
import { OfferInventory } from './offer-inventory'
import { brandOfferInventory } from './offers'
import { AboutFacts, NeedsYou, Overview } from './overview'
import type { BrandPageView, PermittedOffer } from './page-model'
import {
  brandAssetsHref,
  brandHref,
  controlClass,
  Gallery,
  linkClass,
  number,
  Picture,
  Quiet,
  Row,
  Rows,
  Section
} from './parts'
import { PhotoButton } from './photo-buttons'
import { ProductButtons } from './product-buttons'
import { ProfileSections } from './section-cards'
import type { SectionKey } from './sections'
import type { BrandPart } from './tabs'

/**
 * Brand (UI-BRAND), a main GROS page at `/brand`. UI-BRAND-6 (the owner:
 * "super clean", "easy to edit whatever they want"): what waits for him is
 * in one card on top, everything GROS knows is on the page, and each part
 * has its own Edit right where he reads it. Nothing to fill in is open
 * until he asks. Overview is the brand at a glance and every line GROS
 * knows; Voice is his own words; Look is his logo, colors, fonts, footer
 * and social profiles; then the Klaviyo catalog, every picture, the offers
 * and what GROS needs. Desktop first (no phone layout). Every button calls
 * a server action, which checks the owner again.
 */
type Ready = Extract<BrandPageView, { state: 'ready' }>

function ProductPhotoCaption({ image }: { image: KnownImage }) {
  const label = image.photoLabel
  const states = {
    email_or_reference: 'Ready for email',
    reference_only: 'Used as a reference',
    not_product_artwork: 'Not the product itself'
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
          {image.photoCheckFailed ? 'Could not be checked' : 'Not checked yet'}
        </p>
      )}
    </div>
  )
}

/** UI-BRAND-11: the owner's Hide or Show again under one photo. */
function HiddenPhotoCaption({
  image,
  owner
}: {
  image: KnownImage
  owner: boolean
}) {
  return (
    <div className="mt-[var(--space-1)] flex min-h-[var(--space-6)] items-center justify-between gap-[var(--space-1)]">
      <span className="type-caption whitespace-nowrap text-[var(--stone)]">
        {image.hidden ? 'Hidden' : ''}
      </span>
      {owner ? (
        <PhotoButton
          url={image.url}
          name={image.alt ?? 'photo'}
          hidden={image.hidden === true}
        />
      ) : null}
    </div>
  )
}

/** COPY-STYLE-001: the style GROS writes in; the examples are in setup. */
function ChosenStyle({
  view
}: {
  view: Extract<BrandPageView, { state: 'ready' }>
}) {
  const voice = view.views.find((v) => v.section === 'tone')?.facts?.voice ?? ''
  const pick = pickedVoice(voice)
  const style = pick ? copyStyle(pick) : null
  return (
    <Section
      title="Writing style"
      action={
        view.owner ? (
          <ButtonLink
            href="/setup?step=words"
            label={pick ? 'Change style' : 'Choose a style'}
            kind="quiet"
            size="row"
          />
        ) : undefined
      }
    >
      <p className="type-body">
        <strong className="font-semibold">
          {style?.name ?? (pick ? 'Your own words' : 'Not chosen yet')}
        </strong>
        {style ? <> · {style.about}</> : null}
      </p>
    </Section>
  )
}

/** What the Brand menu shows, read from the page's own view. */
export function brandMenuView(
  view: BrandPageView,
  needs: readonly Need[] | null,
  role: 'owner' | 'admin' | 'staff'
): BrandMenuView | null {
  if (view.state === 'error') return null
  return { name: view.name, logo: view.known.logo.onLight, needs, role }
}

export function BrandScreen({
  view,
  part = 'overview',
  offers = null,
  rules = null,
  editing = false,
  angles = null,
  needs = null,
  needsRole = 'staff',
  editSection = null,
  extraLook,
  assistant = defaultAssistant
}: {
  view: BrandPageView
  /** The one part of Brand that is open (UI-BRAND-8). */
  part?: Exclude<BrandPart, 'angles'>
  /** What the owner confirmed shoppers get (the Offers part). */
  offers?: OffersView | null
  /** The owner's do's and don'ts; null when they could not be read. */
  rules?: readonly OwnerRule[] | null
  /** The Offers part is open to change (`?edit=1`). */
  editing?: boolean
  /** ANGLE-001: angles approved and waiting; null when unknown. */
  angles?: { approved: number; waiting: number } | null
  /** What GROS needs; null when it could not be read. */
  needs?: readonly Need[] | null
  needsRole?: 'owner' | 'admin' | 'staff'
  /** A card already open to edit (`?edit=tone`). */
  editSection?: SectionKey | null
  /** The email footer and the social profiles (Look). */
  extraLook?: ReactNode
  assistant?: string
}) {
  if (view.state === 'error')
    return (
      <BrandFrame current={part} menu={null} assistant={assistant}>
        <ErrorState
          title="Brand did not open"
          reason={view.reason}
          action={<ButtonLink href={brandHref} label="Try again" />}
        />
      </BrandFrame>
    )
  const sections = (only: 'identity' | 'voice') => (
    <ProfileSections
      views={view.views}
      owner={view.owner}
      products={view.products}
      assistant={assistant}
      canRedo={view.canRedo}
      startEditing={editSection}
      only={only}
    />
  )
  return (
    <BrandFrame
      current={part}
      menu={brandMenuView(view, needs, needsRole)}
      assistant={assistant}
    >
      <Unread parts={view.known.unread} />
      {/* What stops emails (his yes on the brand) shows on every part. */}
      <NeedsYou
        view={view}
        needs={null}
        assistant={assistant}
        overview={part === 'overview'}
      />
      {part === 'overview' ? (
        <>
          <HashRoute />
          <div
            id="needs"
            className="flex scroll-mt-[var(--space-6)] flex-col gap-[var(--space-5)]"
          >
            <NeedsContent needs={needs ?? null} role={needsRole} />
          </div>
          <Overview view={view} angles={angles} />
        </>
      ) : part === 'about' ? (
        <>
          {sections('identity')}
          <AboutFacts view={view} assistant={assistant} />
        </>
      ) : part === 'voice' ? (
        <>
          <ChosenStyle view={view} />
          {sections('voice')}
        </>
      ) : part === 'rules' ? (
        <Section title="Do’s and don’ts">
          {rules ? (
            <RulePanels rules={rules} owner={view.owner} />
          ) : (
            <p role="status" className="type-body">
              Your rules could not be read just now. Nothing was changed. Open
              this page again in a minute.
            </p>
          )}
        </Section>
      ) : part === 'look' ? (
        <Look known={view.known} owner={view.owner} />
      ) : part === 'footer' ? (
        extraLook
      ) : part === 'products' ? (
        <Products
          known={view.known}
          timezone={view.timezone}
          owner={view.owner}
        />
      ) : part === 'photos' ? (
        <Images known={view.known} assistant={assistant} owner={view.owner} />
      ) : part === 'offers' ? (
        offers ? (
          <>
            <OffersPage view={offers} canEdit={view.owner} editing={editing} />
            {editing && view.owner ? null : (
              <details className={offerStyles.more}>
                <summary>Offers GROS found and planned</summary>
                <Offers view={view} assistant={assistant} />
              </details>
            )}
          </>
        ) : (
          <Offers view={view} assistant={assistant} />
        )
      ) : null}
    </BrandFrame>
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

/** Why no email shows a product, in the owner's words. */
const hiddenWords = (reason: string | null) =>
  reason === 'owner_hidden'
    ? 'Hidden by you'
    : reason === 'no_image'
      ? 'Not in emails: no photo'
      : reason
        ? 'Not used in emails'
        : ''

function ProductTable({
  products,
  label,
  owner
}: {
  products: readonly KnownProduct[]
  label: string
  /** The owner pushes a product first or hides it (UI-BRAND-9). */
  owner: boolean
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
        {owner ? <col className="w-[210px]" /> : null}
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
          {owner ? (
            <th scope="col" className={head}>
              <span className="sr-only">Your choice</span>
            </th>
          ) : null}
        </tr>
      </thead>
      <tbody>
        {products.map((p) => (
          <tr
            key={p.id}
            className={p.hiddenReason === 'owner_hidden' ? 'opacity-60' : ''}
          >
            <td className={cell}>
              <Thumb product={p} />
            </td>
            <td className={`${cell} pr-[var(--space-6)]`}>
              <p className="type-body-strong truncate">{p.title}</p>
              <p className="type-caption truncate text-[var(--stone)]">
                {[
                  p.pushedFirst ? 'Pushed first by you' : '',
                  p.rank ? `Best seller ${p.rank}` : '',
                  p.newArrival ? 'New' : '',
                  hiddenWords(p.hiddenReason)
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
            {owner ? (
              <td className={cell}>
                <ProductButtons
                  id={p.id}
                  title={p.title}
                  state={
                    p.hiddenReason === 'owner_hidden'
                      ? 'hidden'
                      : p.pushedFirst
                        ? 'first'
                        : p.hiddenReason
                          ? 'blocked'
                          : 'normal'
                  }
                />
              </td>
            ) : null}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Products({
  known,
  timezone,
  owner
}: {
  known: Known
  timezone: string
  owner: boolean
}) {
  const { winners, quiet } = splitProducts(known.products)
  const synced = known.catalog
    ? `${!known.catalog.live ? 'Sample catalog' : known.catalog.store ? 'Synced from Shopify' : 'Synced from Klaviyo'} · ${formatBrandDateTime(known.catalog.syncedAt, timezone) ?? 'time unknown'}`
    : 'Not synced yet'
  return (
    <>
      <Section title="Winning products" note={synced}>
        {winners.length ? (
          <ProductTable
            products={winners}
            label="Winning products"
            owner={owner}
          />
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
          note={`${number(quiet.length)} ${quiet.length === 1 ? 'product' : 'products'}`}
        >
          <ProductTable
            products={quiet}
            label="Products with no sales"
            owner={owner}
          />
        </Section>
      ) : null}
    </>
  )
}

/* ──────────────────────────────── Images ──────────────────────────────── */

function Images({
  known,
  assistant,
  owner
}: {
  known: Known
  assistant: string
  /** Only the owner hides a photo or shows it again. */
  owner: boolean
}) {
  const parts = [
    {
      title: 'Product photos',
      productLabels: true,
      images: known.images.product,
      none: 'No product photos found yet.'
    },
    {
      title: 'Lifestyle photos',
      canHide: true,
      images: known.images.lifestyle,
      none: 'No lifestyle photos found on your website yet.'
    },
    {
      title: 'Customer photos',
      canHide: true,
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
              caption={
                part.productLabels
                  ? (image) => <ProductPhotoCaption image={image} />
                  : part.canHide && (owner || part.images.some((i) => i.hidden))
                    ? (image) => (
                        <HiddenPhotoCaption image={image} owner={owner} />
                      )
                    : undefined
              }
              whole={!!part.productLabels}
            />
          ) : (
            <Quiet>{part.none}</Quiet>
          )}
        </Section>
      ))}
      <Cutouts known={known} assistant={assistant} count={count} />
      <p className="type-body px-[var(--space-2)]">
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

/* ──────────────────────────────── Offers ──────────────────────────────── */

const offerKinds: Record<string, string> = {
  evergreen: 'Always on',
  discount: 'Discount',
  sitewide: 'Sitewide offer'
}

function Offers({ view }: { view: Ready; assistant: string }) {
  const { known, timezone } = view
  return (
    <Section title="Offers GROS found">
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
              <NavigationLink
                href={'/brand/offers?edit=1' as Route}
                className={linkClass}
              >
                Change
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
            label="Starts"
            name="starts_at"
            type="date"
            defaultValue={new Date().toISOString().slice(0, 10)}
            required
          />
          <Field
            label="Ends"
            name="ends_at"
            type="date"
            defaultValue={futureIso(30).slice(0, 10)}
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

export {
  brandAssetsHref,
  brandBookHref,
  brandHref,
  brandVersionHref,
  controlClass
} from './parts'
