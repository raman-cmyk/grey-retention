import type { ReactNode } from 'react'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Field } from '@/components/gros/input'
import { AngleItem, LearnFromAds } from '@/features/angles/screen'
import type { Angle } from '@/features/angles/view'
import { FooterPicker } from '@/features/brand-footer/picker'
import {
  ColorsEditor,
  FontsEditor,
  LogoEditor
} from '@/features/brand-look/editors'
import type { KnownProduct } from '@/features/brand-profile/known'
import { controlClass, LogoBox, Picture } from '@/features/brand-profile/parts'
import { KeepFresh } from '@/features/strategy/refresh'
import type { ProductChoice } from './choices'
import type { SetupView } from './flow'
import {
  chooseProduct,
  confirmLook,
  confirmPage,
  correctCustomers,
  readStoreAgain
} from './setup-actions'
import type { CustomerLines, SetupExtras } from './setup-page'
import {
  NotRead,
  OwnerOnly,
  PageEnd,
  Panel,
  setupPath,
  StateWords,
  Title
} from './setup-parts'
import { readerReason } from './setup-readers'
import styles from './setup.module.css'

/** White or ink, whichever reads on `hex` (WCAG relative luminance). */
function textOn(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m?.[1]) return '#FFFFFF'
  const [r = 0, g = 0, b = 0] = [0, 2, 4].map((i) => {
    const c = parseInt(m[1]!.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#0F1410' : '#FFFFFF'
}

/**
 * What GROS found about the brand, one page each (ONB-NEW-001): Look,
 * Products, Customers and Angles. Everything shown was read or is the
 * owner's own word; he changes what is wrong and says it looks right.
 */

/** The page's one main button for the owner; staff see who can press it. */
function LooksRight({
  view,
  step,
  note,
  extra
}: {
  view: SetupView
  step: 'products' | 'customers' | 'angles'
  note?: ReactNode
  /** Instead of the main button (a skip). */
  extra?: ReactNode
}) {
  if (!view.owner) return <OwnerOnly />
  return (
    <PageEnd note={note}>
      {extra ?? (
        <ActionButton
          action={confirmPage}
          label="Looks right"
          fields={{ step }}
        />
      )}
    </PageEnd>
  )
}

/** While a read is queued or under way: he goes on with the next step. */
function Reading({ view, what }: { view: SetupView; what: string }) {
  const next = view.flow?.steps[view.flow.current]
  return (
    <>
      <p className="type-body text-[var(--stone)]" role="status">
        GROS is still reading your {what}. It shows here when it’s ready.
      </p>
      <KeepFresh />
      <PageEnd note="You can go on while this runs">
        {next ? (
          <ButtonLink
            href={setupPath(next.key)}
            label={`Go on to ${next.name}`}
          />
        ) : null}
      </PageEnd>
    </>
  )
}

const waits = (view: SetupView, key: 'look' | 'products') =>
  !!view.flow?.steps.find((s) => s.key === key)?.waiting

/** A read that stopped or never ran, with the one way to start it again. */
function Unread({
  view,
  reader
}: {
  view: SetupView
  reader: 'site' | 'catalog'
}) {
  const step = view.reading?.steps.find((s) => s.key === reader)
  if (step?.state !== 'failed' && step?.state !== 'not_started') return null
  // A sample connection has no products to read: Try again would do nothing.
  if (reader === 'catalog' && view.klaviyo?.mode === 'sample') return null
  return (
    <div className={styles.row}>
      <span className={styles.rowWords}>
        <strong>
          {reader === 'site'
            ? 'Your website is not read'
            : 'Your products are not read'}
        </strong>
        <span>
          {step.state === 'failed'
            ? readerReason(reader, step.failure)
            : 'GROS has not started yet.'}
        </span>
      </span>
      {view.owner ? (
        <ActionButton
          action={readStoreAgain}
          label="Try again"
          kind="outline"
          size="row"
        />
      ) : null}
    </div>
  )
}

export function LookStep({
  view,
  extras
}: {
  view: SetupView
  extras: SetupExtras
}) {
  const { known, footer } = extras
  if (waits(view, 'look'))
    return (
      <>
        <Title text="Your look" />
        <Reading view={view} what="website" />
      </>
    )
  // A part that could not be read is never offered for changing.
  const can = (part: string) => view.owner && !known?.unread.includes(part)
  const main = known?.colors[0]
  const heading = known?.fonts.find((f) => /head/i.test(f.use))
  return (
    <>
      <Title text="Your look" />
      <p className={styles.intro}>Found on your store</p>
      <Unread view={view} reader="site" />
      {!known ? (
        <NotRead what="Your look" />
      ) : (
        <>
          <Panel id="logo" title="Logo">
            <div className={styles.two}>
              {(
                [
                  ['light', known.logo.onLight, known.logo.ownLight],
                  ['dark', known.logo.onDark, known.logo.ownDark]
                ] as const
              ).map(([appearance, url, own]) => (
                <div key={appearance} className={styles.stack}>
                  <LogoBox
                    url={url}
                    dark={appearance === 'dark'}
                    className="h-[132px] w-full"
                    onMist
                  />
                  <p className={styles.note}>
                    {`For ${appearance} backgrounds`}
                    {url ? (own ? ' · Yours' : '') : ' · Not found'}
                  </p>
                  {can('logo') ? (
                    <LogoEditor
                      appearance={appearance}
                      has={!!url}
                      own={!!own}
                    />
                  ) : null}
                </div>
              ))}
            </div>
          </Panel>
          <Panel id="colors" title="Colors">
            <div className={styles.inner}>
              <ColorsEditor
                colors={known.colors}
                found={known.siteColors}
                main={known.mainColor}
                revision={known.colorsRevision ?? 0}
                editable={can('colors')}
              />
            </div>
          </Panel>
          <div className={styles.two}>
            <Panel id="fonts" title="Fonts">
              <div className={styles.inner}>
                <FontsEditor
                  fonts={known.fonts}
                  choice={known.fontChoice ?? null}
                  editable={can('fonts')}
                />
              </div>
            </Panel>
            <Panel id="buttons" title="Corners and buttons">
              <div className={styles.inner}>
                {main ? (
                  <span
                    className={styles.sampleButton}
                    style={{
                      backgroundColor: main,
                      color: textOn(main),
                      borderRadius: extras.buttonRadius ?? 8,
                      fontFamily: heading
                        ? `"${heading.family}", sans-serif`
                        : undefined
                    }}
                  >
                    Shop now
                  </span>
                ) : (
                  <p className={styles.note}>Add your main color first</p>
                )}
              </div>
            </Panel>
          </div>
          <Panel
            id="footer"
            title="Email footer"
            note={
              footer?.style
                ? 'Chosen'
                : 'Emails end with the simple one until you choose'
            }
          >
            {footer ? (
              <details className={styles.more}>
                <summary>
                  {view.owner ? 'Change footer' : 'See the footers'}
                </summary>
                <div className={styles.inner}>
                  <FooterPicker view={footer} owner={view.owner} from="setup" />
                </div>
              </details>
            ) : (
              <NotRead what="Your footers" />
            )}
          </Panel>
        </>
      )}
      {!view.owner ? (
        <OwnerOnly />
      ) : known ? (
        <PageEnd note="Change this any time in Brand">
          <ActionButton
            action={confirmLook}
            label="Looks right"
            fields={{ site: view.brand?.domain ?? '' }}
          />
        </PageEnd>
      ) : null}
    </>
  )
}

/** Why GROS leaves a product out by itself, in the owner's words. */
const hiddenWords: Record<string, string> = {
  no_image: 'No photo found',
  currency: 'Priced in another currency',
  duplicate: 'The same as another product',
  unpublished: 'Not on your store',
  retired: 'No longer in your store',
  not_picked: 'An extra, like shipping cover'
}
const shownFirst = 8

export function ProductsStep({
  view,
  extras
}: {
  view: SetupView
  extras: SetupExtras
}) {
  const { known, products: stillPromoted } = extras
  if (waits(view, 'products'))
    return (
      <>
        <Title text="Your products" />
        <Reading view={view} what="products" />
      </>
    )
  const readable = known && stillPromoted && !known.unread.includes('products')
  if (!readable)
    return (
      <>
        <Title text="Your products" />
        <NotRead what="Your products" />
        {view.owner ? null : <OwnerOnly />}
      </>
    )
  const all = [...known.products].sort(
    (a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9)
  )
  // Hidden here or on Brand: the same record.
  const choice = (p: KnownProduct): ProductChoice | undefined =>
    p.hiddenReason === 'owner_hidden'
      ? 'never'
      : stillPromoted.has(p.id)
        ? 'sold_out_ok'
        : undefined
  const never = all.filter((p) => choice(p) === 'never')
  const rest = all.filter((p) => choice(p) !== 'never')
  const soldOut = rest.filter((p) => !p.hiddenReason && p.stock === 0)
  // A best seller without a photo is worth a word; the rest is only listed.
  const noPhoto = rest.filter((p) => p.hiddenReason === 'no_image')
  const ready = rest.filter((p) => !p.hiddenReason && p.stock !== 0)
  const left = rest.filter(
    (p) => p.hiddenReason && p.hiddenReason !== 'no_image'
  )
  const needs = [...soldOut, ...noPhoto]
  const line = (p: KnownProduct, words: string, end: ReactNode = null) => (
    <ProductLine key={p.id} product={p} words={words}>
      {view.owner ? end : null}
    </ProductLine>
  )
  const button = (
    p: KnownProduct,
    value: ProductChoice | 'none',
    label: string,
    kind: 'outline' | 'quiet' = 'quiet'
  ) => (
    <ActionButton
      action={chooseProduct}
      label={label}
      spokenLabel={p.title}
      kind={kind}
      size="row"
      fields={{ product: p.id, choice: value }}
    />
  )
  // Sold out and still promoted: the catalog gives its stock as unknown.
  const readyLine = (p: KnownProduct) =>
    choice(p) === 'sold_out_ok' && p.stock === null
      ? line(
          p,
          'Sold out. You still promote it',
          button(p, 'none', 'Wait for stock')
        )
      : line(
          p,
          p.rank && p.rank <= 5
            ? 'Best seller'
            : p.newArrival
              ? 'New'
              : 'Ready',
          button(p, 'never', 'Never promote')
        )
  return (
    <>
      <Title text="Your products" />
      <Unread view={view} reader="catalog" />
      {/* One place for the answers, kept when a product moves. */}
      <ActionAnswers>
        {!all.length ? (
          <p className="type-body text-[var(--stone)]">
            {view.klaviyo?.mode === 'sample'
              ? 'Sample connection. Your products show once your real Klaviyo is connected.'
              : 'No products found yet. They come from Klaviyo or Shopify by themselves.'}
          </p>
        ) : null}
        {needs.length ? (
          <Panel
            id="needs"
            title="Needs you"
            end={<span className={styles.note}>{needs.length} left</span>}
          >
            <ul className={styles.rows}>
              {soldOut.map((p) =>
                line(
                  p,
                  'Sold out. GROS waits until it’s back',
                  <>
                    {button(p, 'sold_out_ok', 'Still promote it', 'outline')}
                    {button(p, 'never', 'Never promote')}
                  </>
                )
              )}
              {noPhoto.map((p) =>
                line(
                  p,
                  'No photo found. Add one in your store and GROS picks it up',
                  button(p, 'never', 'Never promote')
                )
              )}
            </ul>
          </Panel>
        ) : null}
        {ready.length ? (
          <Panel
            id="ready"
            title="Ready"
            end={<span className={styles.note}>{ready.length}</span>}
          >
            <ul className={styles.rows}>
              {ready.slice(0, shownFirst).map(readyLine)}
            </ul>
            {ready.length > shownFirst ? (
              <details className={styles.more}>
                <summary>{`Show ${ready.length - shownFirst} more`}</summary>
                <ul className={styles.rows}>
                  {ready.slice(shownFirst).map(readyLine)}
                </ul>
              </details>
            ) : null}
          </Panel>
        ) : null}
        {all.length ? (
          <Panel
            id="never"
            title="Never promote"
            note={never.length || left.length ? undefined : 'Nothing here yet'}
          >
            {never.length ? (
              <ul className={styles.rows}>
                {never.map((p) =>
                  line(p, 'You said no', button(p, 'none', 'Allow again'))
                )}
              </ul>
            ) : null}
            {left.length ? (
              <details className={styles.more}>
                <summary>{`${left.length} GROS leaves out itself`}</summary>
                <ul className={styles.rows}>
                  {left.map((p) =>
                    line(
                      p,
                      hiddenWords[p.hiddenReason!] ?? 'Not used in emails'
                    )
                  )}
                </ul>
              </details>
            ) : null}
            {view.owner && ready.length ? (
              <details className={styles.more}>
                <summary>Add a product</summary>
                <div className={styles.form}>
                  <ActionButton
                    action={chooseProduct}
                    label="Never promote it"
                    kind="outline"
                    size="row"
                    fields={{ choice: 'never' }}
                  >
                    <label className={styles.select}>
                      Product
                      <select name="product" className={controlClass}>
                        {ready.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.title}
                          </option>
                        ))}
                      </select>
                    </label>
                  </ActionButton>
                </div>
              </details>
            ) : null}
          </Panel>
        ) : null}
      </ActionAnswers>
      <LooksRight view={view} step="products" />
    </>
  )
}

function ProductLine({
  product,
  words,
  children
}: {
  product: KnownProduct
  words: string
  children?: ReactNode
}) {
  return (
    <li className={styles.row}>
      {product.image ? (
        <Picture
          image={{ url: product.image, alt: '' }}
          className="size-14 shrink-0 rounded-[14px] object-cover"
        />
      ) : (
        <span aria-hidden className={styles.noPhoto} />
      )}
      <span className={styles.rowWords}>
        <strong>{product.title}</strong>
        <span>{[product.price, words].filter(Boolean).join(' · ')}</span>
      </span>
      <span className={styles.rowEnd}>{children}</span>
    </li>
  )
}

const customerParts = [
  {
    key: 'who',
    section: 'customers.who',
    title: 'Who they are',
    empty: 'GROS found nothing about who buys yet',
    add: 'Add a group',
    label: 'Who are they?'
  },
  {
    key: 'love',
    section: 'customers.love',
    title: 'What they want',
    empty: 'GROS found no reviews that say it yet',
    add: 'Add what they want',
    label: 'What do they want?'
  },
  {
    key: 'worries',
    section: 'customers.worries',
    title: 'What stops them',
    empty: 'GROS found no worries in your reviews yet',
    add: 'Add a worry',
    label: 'What stops them?'
  }
] as const satisfies readonly {
  key: keyof CustomerLines
  [k: string]: string
}[]

export function CustomersStep({
  view,
  extras
}: {
  view: SetupView
  extras: SetupExtras
}) {
  const { customers, orders = [] } = extras
  return (
    <>
      <Title text="Who buys from you" />
      {orders.length ? (
        <Panel id="orders" title="From your orders">
          <dl className={styles.numbers}>
            {orders.map((o) => (
              <div key={o.label}>
                <dt>{o.label}</dt>
                <dd>{o.value}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      ) : null}
      {!customers ? (
        <NotRead what="Your customers" />
      ) : (
        <ActionAnswers>
          {customerParts.map((part) => (
            <Panel
              key={part.key}
              id={part.key}
              title={part.title}
              note={customers[part.key].length ? undefined : part.empty}
            >
              {customers[part.key].length ? (
                <ul className={styles.rows}>
                  {customers[part.key].map((text) => (
                    <CustomerLine
                      key={text}
                      text={text}
                      section={part.section}
                      label={part.label}
                      owner={view.owner}
                    />
                  ))}
                </ul>
              ) : null}
              {view.owner ? (
                <details
                  // A saved line is a new list: the form closes with it.
                  key={customers[part.key].join('|')}
                  className={styles.more}
                >
                  <summary>{part.add}</summary>
                  <div className={styles.form}>
                    <ActionButton
                      action={correctCustomers}
                      label="Add"
                      spokenLabel={part.title}
                      kind="outline"
                      size="row"
                      fields={{ section: part.section, action: 'add' }}
                    >
                      <Field
                        label={part.label}
                        name="value"
                        maxLength={300}
                        required
                      />
                    </ActionButton>
                  </div>
                </details>
              ) : null}
            </Panel>
          ))}
        </ActionAnswers>
      )}
      <LooksRight view={view} step="customers" />
    </>
  )
}

function CustomerLine({
  text,
  section,
  label,
  owner
}: {
  text: string
  section: string
  label: string
  owner: boolean
}) {
  const fields = { section, original: text }
  return (
    <li className={styles.row}>
      <span className={styles.rowWords}>
        <strong>{text}</strong>
      </span>
      {owner ? (
        <>
          <span className={styles.rowEnd}>
            <ActionButton
              action={correctCustomers}
              label="Not them"
              spokenLabel={text}
              kind="quiet"
              size="row"
              fields={{ ...fields, action: 'remove' }}
            />
          </span>
          <details className={styles.rowMore}>
            <summary aria-label={`Edit: ${text}`}>Edit</summary>
            <ActionButton
              action={correctCustomers}
              label="Save"
              spokenLabel={text}
              kind="outline"
              size="row"
              fields={{ ...fields, action: 'replace' }}
            >
              <Field
                label={label}
                name="value"
                defaultValue={text}
                maxLength={300}
                required
              />
            </ActionButton>
          </details>
        </>
      ) : null}
    </li>
  )
}

export function AnglesStep({
  view,
  extras
}: {
  view: SetupView
  extras: SetupExtras
}) {
  const angles = extras.angles
  if (!angles || angles.state === 'error')
    return (
      <>
        <Title text="Why people buy" />
        <NotRead what="Your angles" />
        {view.owner ? null : <OwnerOnly />}
      </>
    )
  const groups: [string, string, string | undefined, Angle[]][] = [
    [
      'proven',
      'Proven by sales',
      undefined,
      angles.angles.filter((a) => a.bySales)
    ],
    [
      'testing',
      'Worth testing',
      'No sales proof yet',
      angles.angles.filter((a) => !a.bySales)
    ]
  ]
  return (
    <>
      <Title text="Why people buy" />
      <ActionAnswers>
        {groups.map(([id, title, note, list]) =>
          list.length ? (
            <Panel key={id} id={id} title={title} note={note}>
              <ul className={`${styles.inner} ${styles.angles}`}>
                {list.map((a) => (
                  <AngleItem key={a.id} angle={a} owner={view.owner} />
                ))}
              </ul>
            </Panel>
          ) : null
        )}
      </ActionAnswers>
      {angles.angles.length ? null : (
        <p className="type-body text-[var(--stone)]">
          {angles.emails === 'reading'
            ? 'GROS is reading your past emails. Reasons to buy show here.'
            : 'No reasons to buy found yet. Let Claude read your ads, or go on and come back later in Brand.'}
        </p>
      )}
      {angles.emails === 'reading' ? <KeepFresh /> : null}
      {view.owner ? (
        angles.angles.length ? (
          <details className={styles.more}>
            <summary>Learn more reasons from my ads</summary>
            <LearnFromAds prompt={angles.adsPrompt} />
          </details>
        ) : (
          <LearnFromAds prompt={angles.adsPrompt} />
        )
      ) : null}
      <LooksRight
        view={view}
        step="angles"
        note={
          angles.approved ? (
            <StateWords state="ok" words={`${angles.approved} approved`} />
          ) : angles.angles.length ? (
            'Approve at least one'
          ) : undefined
        }
        extra={
          angles.approved ? undefined : (
            <ActionButton
              action={confirmPage}
              label="Skip for now"
              kind="outline"
              fields={{ step: 'angles', skip: '1' }}
            />
          )
        }
      />
    </>
  )
}
