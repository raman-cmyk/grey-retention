import type { Route } from 'next'
import type { ReactNode } from 'react'
import { AppPage, defaultAssistant } from '@/components/gros/nav'
import { NavigationLink } from '@/components/gros/navigation-link'
import { mayFix, needsSummary, type Need } from '@/features/needs/registry'
import { cn } from '@/lib/utils'
import { Picture } from './parts'
import { brandParts, brandTabHref, partOfHref, type BrandPart } from './tabs'

type Role = 'owner' | 'admin' | 'staff'

/** What the menu shows about the brand, whichever part is open. */
export type BrandMenuView = {
  name: string
  logo: string | null
  /** What GROS needs; null when it could not be read. */
  needs: readonly Need[] | null
  role: Role
}

/** The brand could not be read: the menu still leads to every part. */
const unreadMenu: BrandMenuView = {
  name: '',
  logo: null,
  needs: null,
  role: 'staff'
}

/** The parts that wait for this person, so the menu can point at them. */
export function partsThatWait(needs: readonly Need[] | null, role: Role) {
  const waits = new Set<BrandPart>()
  for (const need of needsSummary(needs ?? []).left) {
    if (need.state !== 'needs_you' || !need.fix || !mayFix(need, role)) continue
    const part = partOfHref(need.fix.href)
    if (part && part !== 'overview') waits.add(part)
  }
  return waits
}

/**
 * The Brand menu (UI-BRAND-8): it stays on the left of every part, so the
 * owner is always one click from any of them and never needs a way back.
 */
function BrandMenu({
  current,
  menu
}: {
  current: BrandPart
  menu: BrandMenuView
}) {
  const waits = partsThatWait(menu.needs, menu.role)
  const summary = menu.needs ? needsSummary(menu.needs) : null
  return (
    <nav
      aria-label="Brand"
      className="sticky top-[var(--space-5)] flex w-[232px] shrink-0 flex-col gap-[var(--space-1)] rounded-[var(--radius-lg)] bg-[var(--white)] p-[var(--space-3)] max-lg:static max-lg:w-full"
    >
      <div className="flex items-center gap-[var(--space-3)] px-[var(--space-2)] pt-[var(--space-2)] pb-[var(--space-3)]">
        {menu.logo ? (
          <span className="flex size-[44px] shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-sm)] bg-[var(--mist)] p-[var(--space-1)]">
            <Picture
              image={{ url: menu.logo, alt: '' }}
              className="max-h-full max-w-full object-contain"
            />
          </span>
        ) : null}
        <span className="flex min-w-0 flex-col">
          <span className="type-body-strong truncate">
            {menu.name || 'Your brand'}
          </span>
          {summary ? (
            <span className="type-caption text-[var(--stone)]">
              {summary.ready} of {summary.total} ready
            </span>
          ) : null}
        </span>
      </div>
      {brandParts.map((part, i) => (
        <NavigationLink
          key={part.key}
          href={brandTabHref(part.key) as Route}
          aria-current={part.key === current ? 'page' : undefined}
          className={cn(
            'type-body flex min-h-[var(--control-sm)] items-center justify-between gap-[var(--space-2)] rounded-[var(--radius-pill)] px-[var(--space-4)]',
            i > 0 &&
              brandParts[i - 1]?.group !== part.group &&
              'mt-[var(--space-2)]',
            part.key === current
              ? 'bg-[var(--lime)] font-semibold text-[var(--forest)]'
              : 'text-[var(--ink-soft)] hover:bg-[var(--mist)]'
          )}
        >
          {part.label}
          {waits.has(part.key) ? (
            <span
              role="img"
              aria-label="Needs you"
              className="size-[10px] shrink-0 rounded-full bg-[var(--signal)]"
            />
          ) : null}
        </NavigationLink>
      ))}
    </nav>
  )
}

/**
 * Every part of Brand sits in this frame: the app's top bar, the Brand
 * menu on the left, and the part's cards beside it.
 */
export function BrandFrame({
  current,
  menu,
  action,
  assistant = defaultAssistant,
  children
}: {
  current: BrandPart
  /** Null when the brand could not be read: the part shows why. */
  menu: BrandMenuView | null
  /** The part's one button, beside its title. */
  action?: ReactNode
  assistant?: string
  children: ReactNode
}) {
  const part = brandParts.find((p) => p.key === current)
  const title = current === 'overview' ? 'Your brand' : (part?.label ?? 'Brand')
  return (
    <AppPage current="brand" title="Brand" assistant={assistant}>
      <div className="flex items-start gap-[var(--space-5)] max-lg:flex-col">
        <BrandMenu current={current} menu={menu ?? unreadMenu} />
        <div className="flex min-w-0 flex-1 flex-col gap-[var(--space-5)] max-lg:w-full">
          {/* The menu already says where he is: no title, no line under it. */}
          <h2 className="sr-only">{title}</h2>
          {action ? <div className="flex justify-end">{action}</div> : null}
          {children}
        </div>
      </div>
    </AppPage>
  )
}
