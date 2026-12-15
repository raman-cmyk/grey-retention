import type { ReactNode } from 'react'
import { Check } from 'lucide-react'
import { SiteArt, SitePage } from './site-chrome'

/**
 * SITE-002: the account screens (sign in, reset) in the website's look:
 * the top bar, one white card in the middle with a character looking over
 * its top edge, and the footer. The form inside is the app's own working
 * form; this only draws around it. No motion.
 */
export function SiteAuthCard({
  art = 'envelope-peek',
  current,
  children
}: {
  art?: 'envelope-peek' | 'envelope-key'
  current?: '/login'
  children: ReactNode
}) {
  return (
    <SitePage current={current}>
      <main className="flex flex-1 justify-center px-[var(--space-4)] pt-[var(--space-12)] pb-[var(--space-6)]">
        <div className="relative w-full max-w-[480px] pt-[92px]">
          <SiteArt
            name={art}
            className="absolute top-0 left-1/2 z-10 h-[120px] w-[120px] -translate-x-1/2"
          />
          <div className="relative flex flex-col gap-[var(--space-6)] rounded-[var(--radius-xl)] bg-[var(--white)] px-[var(--space-8)] pt-[var(--space-10)] pb-[var(--space-8)] max-sm:px-[var(--space-5)]">
            {children}
          </div>
        </div>
      </main>
    </SitePage>
  )
}

const promises = [
  'Drafts only. Nothing sends without you',
  'Only your Klaviyo account is needed',
  'You set the biggest discount'
]

/**
 * Sign up in the website's look: the lime panel on the left says what
 * GROS promises, with the crew; the white card on the right holds the
 * app's own sign-up form. Stacks on a narrow screen.
 */
export function SiteAuthSplit({ children }: { children: ReactNode }) {
  return (
    <SitePage current="/signup">
      <main className="mx-auto grid w-full max-w-[1160px] flex-1 gap-[var(--space-5)] px-[var(--space-4)] pt-[var(--space-10)] pb-[var(--space-6)] lg:grid-cols-2">
        <aside
          aria-label="What you get"
          className="flex flex-col justify-between gap-[var(--space-8)] rounded-[var(--radius-xl)] bg-[var(--lime)] p-[var(--space-10)] text-[var(--forest)] max-sm:p-[var(--space-6)]"
        >
          <div className="flex flex-col gap-[var(--space-5)]">
            <p className="type-display">Start with GROS</p>
            <p className="type-body text-[var(--forest)]">
              Make your account, then connect Klaviyo. The crew starts on your
              first plan
            </p>
            <ul className="flex flex-col gap-[var(--space-3)]">
              {promises.map((line) => (
                <li
                  key={line}
                  className="type-body-strong flex items-center gap-[var(--space-3)]"
                >
                  <span
                    aria-hidden
                    className="flex size-[32px] shrink-0 items-center justify-center rounded-[var(--radius-pill)] bg-[var(--forest)] text-[var(--lime)]"
                  >
                    <Check size={18} strokeWidth={2.4} />
                  </span>
                  {line}
                </li>
              ))}
            </ul>
          </div>
          <div className="flex items-end justify-center gap-[var(--space-4)] rounded-[var(--radius-lg)] bg-[var(--lime-tile)] px-[var(--space-4)] pt-[var(--space-8)] pb-[var(--space-3)]">
            <SiteArt name="envelope" className="h-[108px] w-[108px]" />
            <SiteArt name="calendar" className="h-[108px] w-[108px]" />
            <SiteArt name="robot" className="h-[108px] w-[108px]" />
          </div>
        </aside>
        <div className="flex flex-col justify-center gap-[var(--space-6)] rounded-[var(--radius-xl)] bg-[var(--white)] p-[var(--space-10)] max-sm:p-[var(--space-6)]">
          {children}
        </div>
      </main>
    </SitePage>
  )
}

/** A short line under a title, in stone. */
export function SiteLead({ children }: { children: ReactNode }) {
  return (
    <p className="type-body -mt-[var(--space-3)] text-[var(--stone)]">
      {children}
    </p>
  )
}

/** The line at the bottom of a card that leads to the other screen. */
export function SiteSwitch({
  question,
  href,
  label
}: {
  question: string
  href: string
  label: string
}) {
  return (
    <p className="type-body text-center text-[var(--stone)]">
      {question}{' '}
      <a
        href={href}
        className="type-body-strong text-[var(--forest)] underline underline-offset-4"
      >
        {label}
      </a>
    </p>
  )
}
