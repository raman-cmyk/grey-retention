import type { ReactNode } from 'react'
import { grosRoot } from '@/components/gros/font'
import { Mark } from '@/components/gros/mark'
import { cn } from '@/lib/utils'

/**
 * SITE-002: the public website's top bar and footer, drawn in React so the
 * app's own public pages (sign in, sign up, reset, Not found, Privacy,
 * Terms) look like the static website in public/. The marketing pages
 * are static files the app serves (SITE-001), so these are plain links,
 * not app routes.
 */
const pageLinks = [
  { href: '/#how', label: 'How it works' },
  { href: '/#crew', label: 'The crew' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/about', label: 'About' },
  { href: '/#faq', label: 'FAQ' }
] as const

const pill =
  'inline-flex h-[48px] shrink-0 items-center justify-center rounded-[var(--radius-pill)] px-[var(--space-6)] type-body-strong max-sm:h-[40px] max-sm:px-[var(--space-4)]'

export function SiteHeader({
  current,
  plain = false
}: {
  /** The account page shown, so its top bar link says so. */
  current?: '/login' | '/signup'
  /** Only the mark: for pages a signed-in person can land on too. */
  plain?: boolean
}) {
  return (
    <header className="mx-auto w-full max-w-[1160px] px-[var(--space-4)] pt-[var(--space-5)]">
      <nav
        aria-label="Website"
        className="flex items-center justify-between gap-[var(--space-4)] rounded-[var(--radius-pill)] bg-[var(--white)] py-[var(--space-2)] pr-[var(--space-2)] pl-[var(--space-5)] max-sm:gap-[var(--space-2)] max-sm:pl-[var(--space-3)]"
      >
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- the website home is a static file (SITE-001), opened with a full page load */}
        <a href="/" className="flex items-center gap-[var(--space-2)]">
          <Mark size={36} decorative />
          <span className="type-heading text-[var(--ink)]">GROS</span>
        </a>
        {plain ? null : (
          <>
            <ul className="hidden items-center gap-[var(--space-7)] lg:flex">
              {pageLinks.map((link) => (
                <li key={link.href}>
                  <a href={link.href} className="type-body text-[var(--ink)]">
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
            <div className="flex items-center gap-[var(--space-2)]">
              <a
                href="/login"
                aria-current={current === '/login' ? 'page' : undefined}
                className={cn(pill, 'text-[var(--stone)]')}
              >
                Log in
              </a>
              <a
                href="/signup"
                aria-current={current === '/signup' ? 'page' : undefined}
                className={cn(pill, 'bg-[var(--forest)] text-[var(--white)]')}
              >
                {/* A phone has room for two words beside Log in. */}
                <span className="max-sm:hidden">Get early access</span>
                <span className="sm:hidden">Sign up</span>
              </a>
            </div>
          </>
        )}
      </nav>
    </header>
  )
}

const footerColumns = [
  {
    title: 'Product',
    links: [
      { href: '/#how', label: 'How it works' },
      { href: '/#crew', label: 'The crew' },
      { href: '/pricing', label: 'Pricing' },
      { href: '/changelog', label: 'Changelog' }
    ]
  },
  {
    title: 'Company',
    links: [
      { href: '/about', label: 'About' },
      { href: '/contact', label: 'Contact' }
    ]
  },
  {
    title: 'Legal',
    links: [
      // Terms stays unlinked while it is a draft (POLICY-DRAFT).
      { href: '/privacy', label: 'Privacy' }
    ]
  },
  {
    title: 'Start',
    links: [
      { href: '/signup', label: 'Get early access' },
      { href: '/demo', label: 'Book a demo' },
      { href: '/login', label: 'Log in' }
    ]
  }
] as const

export function SiteFooter() {
  return (
    <footer className="mx-auto w-full max-w-[1160px] px-[var(--space-6)] pt-[var(--space-12)] pb-[var(--space-10)]">
      <div className="grid gap-[var(--space-8)] sm:grid-cols-2 lg:grid-cols-[1.4fr_repeat(4,1fr)]">
        <div className="flex flex-col gap-[var(--space-3)]">
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- the website home is a static file (SITE-001), opened with a full page load */}
          <a href="/" className="flex items-center gap-[var(--space-2)]">
            <Mark size={36} decorative />
            <span className="type-heading text-[var(--ink)]">GROS</span>
          </a>
          <p className="type-body text-[var(--stone)]">
            Email autopilot for Klaviyo stores
          </p>
        </div>
        {footerColumns.map((column) => (
          <div
            key={column.title}
            className="flex flex-col gap-[var(--space-3)]"
          >
            <h2 className="type-body-strong text-[var(--ink)]">
              {column.title}
            </h2>
            <ul className="flex flex-col gap-[var(--space-2)]">
              {column.links.map((link) => (
                <li key={link.href}>
                  <a href={link.href} className="type-body text-[var(--stone)]">
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </footer>
  )
}

/**
 * A page in the website's look: the mist page, the top bar, the page's
 * own content (its one `main`) and the footer.
 */
export function SitePage({
  children,
  current,
  plain = false
}: {
  children: ReactNode
  current?: '/login' | '/signup'
  /**
   * The mark alone, no website links or footer: for Not found, the error
   * page and loading, which a signed-in owner or admin can land on too.
   */
  plain?: boolean
}) {
  return (
    <div
      className={grosRoot(
        'flex min-h-dvh flex-col bg-[var(--mist)] text-[var(--ink)]'
      )}
    >
      <SiteHeader current={current} plain={plain} />
      {children}
      {plain ? null : <SiteFooter />}
    </div>
  )
}

/** A character from the website (public/art), only ever decoration. */
export function SiteArt({
  name,
  className
}: {
  name:
    | 'envelope'
    | 'envelope-peek'
    | 'envelope-key'
    | 'calendar'
    | 'robot'
    | 'magnifier'
  className?: string
}) {
  return (
    // A fixed small drawing from public/: next/image adds nothing here.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/art/${name}.svg`}
      alt=""
      aria-hidden
      draggable={false}
      className={cn('block select-none', className)}
    />
  )
}

/** A highlighted word in a title, as on the website ("Welcome back"). */
export function Highlight({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-[var(--radius-sm)] bg-[var(--lime)] [box-decoration-break:clone] px-[0.12em]">
      {children}
    </span>
  )
}
