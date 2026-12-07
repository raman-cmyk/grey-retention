import type { Route } from 'next'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { MessageCircle, Settings } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Card } from './card'
import { grosRoot } from './font'
import { Mark } from './mark'
import { NoticesButton, type NoticeCount } from './notices-button'

/**
 * Nav (BRAND.md): the top bar is the only navigation. The mark and the page
 * title on the left, a white pill menu of six items in the middle (Brand
 * joined the five on 25 Nov, UI-BRAND-2), and on
 * the right the wide Ask GROS button, the round Notifications button
 * (PICK-107) and the round Settings button. No
 * sidebar. On a narrow screen the three parts wrap onto their own lines;
 * nothing hides behind a menu icon.
 */
// Until each GROS screen lands, an item opens the old screen that does its
// job today (typed routes check every address). An item with no screen at
// all (none today) is left out of the bar rather than leading nowhere.
export const navItems = [
  { key: 'home', label: 'Home', href: '/home' },
  { key: 'plan', label: 'Plan', href: '/plan' },
  { key: 'inspiration', label: 'Inspiration', href: '/inspiration' },
  { key: 'audiences', label: 'Audiences', href: '/audiences' },
  { key: 'results', label: 'Results', href: '/results' },
  // UI-BRAND-2 (owner decision of 25 Nov): Brand is a main page, with the
  // Brand book and Brand assets under it.
  { key: 'brand', label: 'Brand', href: '/brand' },
  // POP-001: the brand's signup popups for its website.
  { key: 'popups', label: 'Popups', href: '/popups' }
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
 * The frame of a top bar: the mark and the title on the left, the pill
 * menu (the current item lime) in the middle and the round buttons on the
 * right (`end`). The members' bar and the admin bar (UI-ADM) differ only
 * in their items and their right side.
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
    <header className="flex flex-wrap items-center justify-between gap-[var(--space-4)] py-[var(--space-6)]">
      <div className="flex min-w-0 items-center gap-[var(--space-3)]">
        <Mark size={44} />
        {/* The whole title wraps rather than losing the store's name. */}
        <h1 className="type-page-title min-w-0 break-words">{title}</h1>
      </div>
      <nav aria-label="Main">
        <ul className="gros-menu flex flex-wrap items-center rounded-[var(--radius-pill)] bg-[var(--white)]">
          {items.map((item) => (
            <li key={item.key}>
              <Link
                href={item.href}
                aria-current={item.key === current ? 'page' : undefined}
                className={cn(
                  'gros-menu-item gros-mark inline-flex items-center rounded-[var(--radius-pill)]',
                  item.key === current
                    ? 'bg-[var(--lime)] font-semibold text-[var(--forest)]'
                    : 'font-medium text-[var(--stone)]'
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
  title,
  assistant = defaultAssistant,
  notices = 'ask'
}: {
  current?: NavPlace
  /** The page title; on Home it greets the store. */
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
      title={title}
      items={navItems.flatMap((item) =>
        item.href ? [{ ...item, href: item.href }] : []
      )}
      current={current}
      end={
        <>
          <Link
            href={askHref}
            aria-current={here('ask')}
            className={widePillClass}
          >
            <MessageCircle aria-hidden size={20} strokeWidth={2} />
            Ask {assistant}
          </Link>
          {/* PICK-107: the person's notices, with how many are new. */}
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
  children
}: {
  bar: ReactNode
  children: ReactNode
}) {
  return (
    <div className={grosRoot('min-h-dvh')}>
      <a
        href="#main-content"
        className="type-body-strong sr-only rounded-[var(--radius-pill)] bg-[var(--forest)] px-[var(--space-6)] py-[var(--space-3)] text-[var(--white)] focus:not-sr-only focus:absolute focus:top-[var(--space-4)] focus:left-[var(--space-4)]"
      >
        Skip to content
      </a>
      <div className="mx-auto w-full max-w-[calc(var(--page-max)+var(--space-6)*2)] px-[var(--space-6)] pb-[var(--space-12)]">
        {bar}
        <main
          id="main-content"
          tabIndex={-1}
          className="flex flex-col gap-[var(--space-5)] outline-none"
        >
          {children}
        </main>
      </div>
    </div>
  )
}

/**
 * A page's loading frame under any top bar: the bar at once and one card
 * saying what opens. It draws no `<main>` and no skip link: while the page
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
        <div aria-busy="true" className="flex flex-col gap-[var(--space-5)]">
          <Card>
            <p aria-live="polite" className="type-heading">
              {words}
            </p>
          </Card>
        </div>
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
  children
}: {
  current?: NavPlace
  title: string
  assistant?: string
  /** The bell's count when the page read it (see `TopBar`). */
  notices?: NoticeCount
  children: ReactNode
}) {
  return (
    <PageFrame
      bar={
        <TopBar
          current={current}
          title={title}
          assistant={assistant}
          notices={notices}
        />
      }
    >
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
