import type { Route } from 'next'
import type { ReactNode } from 'react'
import { Card } from '@/components/gros/card'
import { NavigationLink } from '@/components/gros/navigation-link'
import type { KnownImage } from './known'
import { brandTabHref, brandTabs, type BrandTab } from './tabs'

/** The Brand page's shared pieces: one grid, one card, one tab bar. */
export const brandHref = '/brand' as const
export const brandBookHref = '/brand/book' as const
/** Where the owner approves his brand (the first card under the tabs). */
export const brandVersionHref = '/brand#version' as const
/** Brand assets: the owner's own uploads. */
export const brandAssetsHref = '/brand/assets' as const
export const needsHref = '/brand/needs' as const

/** A plain control on the GROS tokens (BRAND.md has no select or text box). */
export const controlClass =
  'type-body w-full rounded-[var(--radius-md)] border-2 border-transparent bg-[var(--mist)] px-[var(--space-4)] text-[var(--ink)] focus:border-[var(--forest)] focus:bg-[var(--white)] focus:outline-none'

/* ───────────── the page's few shared pieces: one grid everywhere ───────────── */

/** A card: its title on the left, one quiet line or action on the right. */
export function Section({
  title,
  note,
  action,
  id,
  children
}: {
  title: string
  note?: ReactNode
  /** A link or button instead of the note. */
  action?: ReactNode
  id?: string
  children: ReactNode
}) {
  return (
    <div id={id} className="h-full scroll-mt-[var(--space-6)]">
      <Card label={title} className="h-full">
        <div className="relative flex flex-col gap-[var(--space-6)]">
          <div className="flex items-baseline justify-between gap-[var(--space-6)]">
            <h2 className="type-heading">{title}</h2>
            {action ??
              (note ? (
                <p className="type-caption text-right text-[var(--stone)]">
                  {note}
                </p>
              ) : null)}
          </div>
          {children}
        </div>
      </Card>
    </div>
  )
}

/** Label on the left (200 px), value on the right: the page's one grid. */
export function Rows({ children }: { children: ReactNode }) {
  return (
    <dl className="grid grid-cols-[200px_minmax(0,1fr)] gap-x-[var(--space-8)] gap-y-[var(--space-6)]">
      {children}
    </dl>
  )
}

export function Row({
  label,
  id,
  children
}: {
  label: string
  id?: string
  children: ReactNode
}) {
  return (
    <>
      <dt className="type-label pt-[2px] text-[var(--stone)]">{label}</dt>
      <dd id={id} className="min-w-0 scroll-mt-[var(--space-6)]">
        {children}
      </dd>
    </>
  )
}

export const Quiet = ({ children }: { children: ReactNode }) => (
  <p className="type-body text-[var(--stone)]">{children}</p>
)

export const linkClass = 'type-body-strong text-[var(--forest)] underline'

/** A picture from the brand's own store, drawn as it is (never resized by us). */
export function Picture({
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
export function Gallery({
  images,
  columns = 6,
  caption
}: {
  images: readonly KnownImage[]
  columns?: 4 | 6
  /** What to say under each picture; then it is shown whole. */
  caption?: (image: KnownImage) => ReactNode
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
              className={caption ? 'size-full object-contain' : undefined}
            />
          </div>
          {caption ? caption(image) : null}
        </li>
      ))}
    </ul>
  )
}

/** The page's parts as links: the one shown is marked, in words too. */
export function Tabs({ current }: { current: BrandTab | 'needs' }) {
  return (
    <nav
      aria-label="Brand sections"
      className="flex flex-wrap gap-x-[var(--space-8)] gap-y-[var(--space-2)] px-[var(--space-2)]"
    >
      {[
        ...brandTabs.map((t) => ({ ...t, href: brandTabHref(t.key) })),
        { key: 'needs', label: 'What GROS needs', href: needsHref }
      ].map((t) => (
        <NavigationLink
          key={t.key}
          href={t.href as Route}
          aria-current={t.key === current ? 'page' : undefined}
          className={
            t.key === current
              ? 'type-body-strong flex min-h-[var(--control-sm)] items-center border-b-2 border-[var(--forest)] text-[var(--ink)]'
              : 'type-body flex min-h-[var(--control-sm)] items-center border-b-2 border-transparent text-[var(--stone)] hover:text-[var(--ink)]'
          }
        >
          {t.label}
        </NavigationLink>
      ))}
    </nav>
  )
}

export const number = (n: number) => new Intl.NumberFormat('en-US').format(n)

/** The quiet way to change a card, named for screen readers. */
export function EditLink({
  href,
  of,
  label = 'Edit'
}: {
  href: string
  /** What it changes or opens, when the label does not say it. */
  of?: string
  label?: string
}) {
  return (
    <NavigationLink
      href={href as Route}
      aria-label={of ? `${label}: ${of}` : undefined}
      className={linkClass}
    >
      {label}
    </NavigationLink>
  )
}

export function LogoBox({
  url,
  dark = false,
  className = 'h-[88px] w-[200px]'
}: {
  url: string | null
  dark?: boolean
  className?: string
}) {
  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-[var(--radius-md)] p-[var(--space-4)] ${className} ${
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
          No logo yet
        </span>
      )}
    </div>
  )
}
