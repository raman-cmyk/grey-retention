import type { Route } from 'next'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { Settings } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { LoadingSignal } from './loading-signal'
import { ConnectionMarks } from './connection-marks'
import { grosRoot } from './font'
import { Mark } from './mark'
import { NoticesButton, type NoticeCount } from './notices-button'

/**
 * Stable member navigation: GROS identity, eight destinations, whether
 * Klaviyo and Claude are active, notifications and settings. Page titles live in the content; Home contains Ask GROS.
 * The identity and geometry stay consistent through loading and navigation.
 */
// Until each GROS screen lands, an item opens the old screen that does its
// job today (typed routes check every address). An item with no screen at
// all (none today) is left out of the bar rather than leading nowhere.
export const navItems = [
  { key: 'home', label: 'Home', href: '/home' },
  { key: 'plan', label: 'Campaigns', href: '/plan' },
  // FLOW-101: the customer journey and the store's own Klaviyo flows.
  { key: 'flows', label: 'Flows', href: '/journey' },
  { key: 'inspiration', label: 'Competitors', href: '/inspiration' },
  { key: 'audiences', label: 'Audiences', href: '/audiences' },
  // UI-BRAND-2 (owner decision of 25 Nov): Brand is a main page, with the
  // Brand book and Brand assets under it.
  { key: 'brand', label: 'Brand', href: '/brand' },
  // POP-001: the brand's signup popups for its website.
  { key: 'popups', label: 'Popups', href: '/popups' },
  // ABT-001: every A/B test of the store, and what to test next.
  { key: 'tests', label: 'A/B tests', href: '/tests' }
] as const satisfies readonly {
  key: string
  label: string
  href: Route | null
}[]
export type NavKey = (typeof navItems)[number]['key']
/** The page's place in the bar: a menu item, or one of the two buttons. */
export type NavPlace = NavKey | 'settings' | 'ask' | 'notices'
export const settingsHref: Route = '/settings'
export const askHref: Route = '/gros'
/** The assistant's name (the white label may rename it). */
export const defaultAssistant = 'GROS'

/** One pill of a top bar's menu. */
export type MenuItem = { key: string; label: string; href: Route }

/** The wide white pill on the right of a bar (Ask GROS). */
export const widePillClass =
  'type-body-strong inline-flex h-[var(--control-md)] items-center gap-[var(--space-2)] rounded-[var(--radius-pill)] bg-[var(--white)] px-[var(--space-6)] text-[var(--ink)]'
/** A round white icon button on the right of a bar (Settings). */
export const roundPillClass =
  'inline-flex size-[var(--control-md)] items-center justify-center rounded-[var(--radius-pill)] bg-[var(--white)] text-[var(--ink)]'

/**
 * Compact top navigation with a stable identity, destinations and utilities.
 * Page headings belong in the content rather than replacing the identity.
 */
export function MenuBar({
  title,
  items,
  current,
  end
}: {
  title: string
  items: readonly MenuItem[]
  current?: string
  end: ReactNode
}) {
  return (
    <header className="gros-topbar flex flex-wrap items-center justify-between gap-5 py-5">
      <Link
        href="/home"
        aria-label={`${title} home`}
        className="flex min-h-11 shrink-0 items-center gap-2.5"
      >
        <Mark size={36} />
        <span className="text-2xl font-semibold">{title}</span>
      </Link>
      <nav aria-label="Main">
        <ul className="flex flex-wrap items-center gap-1">
          {items.map((item) => (
            <li key={item.key}>
              <Link
                href={item.href}
                prefetchOnIntent={['/plan', '/inspiration', '/brand'].includes(
                  item.href
                )}
                aria-current={item.key === current ? 'page' : undefined}
                className={cn(
                  'inline-flex min-h-11 items-center rounded-xl px-4 text-[16px]',
                  item.key === current
                    ? 'bg-[var(--lime-soft)] font-semibold text-[var(--forest)]'
                    : 'font-medium text-[var(--stone)] hover:bg-[var(--white)] hover:text-[var(--ink)]'
                )}
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="flex items-center gap-[var(--space-2)]">{end}</div>
    </header>
  )
}

export function TopBar({
  current,
  assistant = defaultAssistant,
  notices = 'ask'
}: {
  current?: NavPlace
  /** Content title retained for existing callers; identity stays fixed. */
  title: string
  assistant?: string
  /**
   * PICK-107: how the bell knows how many notices are new: it asks (a
   * page), it waits (a loading frame, so a navigation asks once), or the
   * page already read the number (Notifications).
   */
  notices?: NoticeCount
}) {
  const here = (place: NavPlace) => (place === current ? 'page' : undefined)
  return (
    <MenuBar
      title={assistant}
      items={navItems.flatMap((item) =>
        item.href ? [{ ...item, href: item.href }] : []
      )}
      current={current === 'ask' ? 'home' : current}
      end={
        <>
          <ConnectionMarks wait={notices === 'wait'} />
          <NoticesButton
            current={current === 'notices'}
            className={roundPillClass}
            count={notices}
          />
          <Link
            href={settingsHref}
            aria-label="Settings"
            aria-current={here('settings')}
            className={roundPillClass}
          >
            <Settings aria-hidden size={22} strokeWidth={2} />
          </Link>
        </>
      }
    />
  )
}

/**
 * A page's frame under any top bar (`bar`): the mist page, a skip link,
 * the bar, then rows of cards 20 px apart; the content at most 1320 px
 * wide inside a 24 px gutter. Cards stack in one column on a narrow
 * screen; nothing scrolls sideways.
 */
export function PageFrame({
  bar,
  surface = 'mist',
  className,
  children
}: {
  bar: ReactNode
  /** For the content only, never the bar. */
  className?: string
  /** `white`: a white page with mist cards on it (Popups). */
  surface?: 'mist' | 'white'
  children: ReactNode
}) {
  return (
    <div
      className={grosRoot(
        cn('min-h-dvh', surface === 'white' && 'bg-[var(--white)]')
      )}
    >
      <a
        href="#main-content"
        className="type-body-strong sr-only rounded-[var(--radius-pill)] bg-[var(--forest)] px-[var(--space-6)] py-[var(--space-3)] text-[var(--white)] focus:not-sr-only focus:absolute focus:top-[var(--space-4)] focus:left-[var(--space-4)]"
      >
        Skip to content
      </a>
      <div
        className={cn(
          'mx-auto w-full max-w-[calc(var(--page-max)+var(--space-6)*2)] px-[var(--space-6)] pb-[var(--space-12)]',
          surface === 'white' && 'gros-surface-white'
        )}
      >
        {bar}
        <main
          id="main-content"
          tabIndex={-1}
          className={cn(
            'flex flex-col gap-[var(--space-5)] outline-none',
            className
          )}
        >
          {children}
        </main>
      </div>
    </div>
  )
}

/**
 * A page's loading frame under any top bar: the bar at once and the GROS pending illustration. It draws no `<main>` and no skip link: while the page
 * streams in, Next keeps the page hidden beside this fallback, and the
 * page alone holds the one `main#main-content` (two would confuse screen
 * readers and the browser tests).
 */
export function LoadingFrame({
  bar,
  words
}: {
  bar: ReactNode
  words: string
}) {
  return (
    <div className={grosRoot('min-h-dvh')}>
      <div className="mx-auto w-full max-w-[calc(var(--page-max)+var(--space-6)*2)] px-[var(--space-6)] pb-[var(--space-12)]">
        {bar}
        <LoadingSignal words={words} />
      </div>
    </div>
  )
}

/**
 * An app page: the members' top bar over the page frame. GROS screens live
 * in their own route group (no old AppShell around them).
 */
export function AppPage({
  current,
  title,
  assistant,
  notices,
  hideHeading = true,
  surface,
  children
}: {
  current?: NavPlace
  title: string
  assistant?: string
  /** The bell's count when the page read it (see `TopBar`). */
  notices?: NoticeCount
  /** Page names are accessible-only by default; show unique content titles explicitly. */
  hideHeading?: boolean
  /** The page's colour (see `PageFrame`). */
  surface?: 'mist' | 'white'
  children: ReactNode
}) {
  return (
    <PageFrame
      surface={surface}
      // FLOW-112: the Flows pages have their own type sizes (gros.css).
      className={current === 'flows' ? 'gros-flows' : undefined}
      bar={
        <TopBar
          current={current}
          title={title}
          assistant={assistant}
          notices={notices}
        />
      }
    >
      <h1 className={hideHeading ? 'sr-only' : 'type-heading'}>{title}</h1>
      {children}
    </PageFrame>
  )
}

/** A GROS page while its data is read (a route's `loading.tsx`). */
export function LoadingPage({
  current,
  title,
  words,
  assistant
}: {
  current?: NavPlace
  title: string
  /** What is opening, in the owner's words: "Opening Home". */
  words: string
  assistant?: string
}) {
  return (
    <LoadingFrame
      bar={
        <TopBar
          current={current}
          title={title}
          assistant={assistant}
          notices="wait"
        />
      }
      words={words}
    />
  )
}

/** Cards side by side on a laptop, one column below it. */
export function CardRow({
  children,
  columns = 2
}: {
  children: ReactNode
  columns?: 2 | 3
}) {
  return (
    <div
      className={cn(
        'grid grid-cols-1 gap-[var(--space-5)]',
        columns === 3 ? 'xl:grid-cols-3' : 'lg:grid-cols-2'
      )}
    >
      {children}
    </div>
  )
}
