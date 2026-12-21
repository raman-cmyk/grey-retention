import { ButtonLink, buttonClasses } from '@/components/gros/button'
import { Highlight, SiteArt, SitePage } from '@/components/site/site-chrome'

const tiles = [
  { digit: '4', look: 'bg-[var(--lime)] text-[var(--forest)] -rotate-3' },
  { digit: '0', look: 'bg-[var(--forest)] text-[var(--lime)] rotate-2' },
  { digit: '4', look: 'bg-[var(--white)] text-[var(--ink)] -rotate-1' }
]

const others = [
  { href: '/pricing', label: 'Pricing' },
  { href: '/about', label: 'About' },
  { href: '/contact', label: 'Contact' }
]

/**
 * The app's Not found page (UI-AUTH), for every address no page serves
 * and every retired one (the proxy answers those with a 404 here). SITE-002:
 * in the website's look, since anyone can reach it: the 404 tiles, one
 * title, Back to Home for a signed-in owner and the website for anyone else.
 */
export default function NotFound() {
  return (
    <SitePage plain>
      <main className="flex flex-1 flex-col items-center gap-[var(--space-6)] px-[var(--space-4)] pt-[var(--space-12)] text-center">
        <div aria-hidden className="flex items-end gap-[var(--space-3)]">
          <SiteArt
            name="envelope"
            className="h-[96px] w-[96px] max-sm:hidden"
          />
          {tiles.map((tile, i) => (
            <span
              key={i}
              className={`type-display flex h-[150px] w-[130px] items-center justify-center rounded-[var(--radius-lg)] text-[96px] leading-none font-semibold max-sm:h-[104px] max-sm:w-[86px] max-sm:text-[64px] ${tile.look}`}
            >
              {tile.digit}
            </span>
          ))}
          <SiteArt
            name="magnifier"
            className="h-[96px] w-[96px] max-sm:hidden"
          />
        </div>
        <h1 className="type-display">
          Page <Highlight>not found</Highlight>
        </h1>
        <p className="type-body max-w-[460px] text-[var(--stone)]">
          Scout and Reader looked everywhere. This page is not here
        </p>
        <div className="flex flex-wrap justify-center gap-[var(--space-3)]">
          <ButtonLink href="/home" label="Back to Home" />
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- the website home is a static file (SITE-001), opened with a full page load */}
          <a href="/" className={buttonClasses('outline')}>
            Go to the website
          </a>
        </div>
        <p className="type-body flex flex-wrap items-center justify-center gap-[var(--space-2)] text-[var(--stone)]">
          Or try
          {others.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="type-body-strong rounded-[var(--radius-pill)] bg-[var(--white)] px-[var(--space-4)] py-[var(--space-2)] text-[var(--ink)]"
            >
              {link.label}
            </a>
          ))}
        </p>
      </main>
    </SitePage>
  )
}
