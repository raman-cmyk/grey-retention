import type { Route } from 'next'
import { ActionButton } from '@/components/gros/action'
import { buttonClasses } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { CopyButton } from '@/features/popups/copy-button'
import { cn } from '@/lib/utils'
import { grosEmailGroups, grosEmails, withSampleWords } from './samples'
import { sendTestEmail } from './test-action'

/** The font the real email loads, from the app itself: the page's own rules refuse Google's. */
const previewFont = (app: string) =>
  `<style>${[
    [400, 400],
    [700, 600]
  ]
    .map(
      ([weight, file]) =>
        `@font-face{font-family:Urbanist;font-weight:${weight};src:url(${app}/fonts/urbanist-${file}.woff2) format('woff2')}`
    )
    .join('')}</style></head>`

/** Supabase's page of templates for this project, from its own address. */
function templatesPage(supabase?: string) {
  const ref = supabase?.match(/^https:\/\/([a-z0-9]{20})\.supabase\.co/)?.[1]
  return ref
    ? `https://supabase.com/dashboard/project/${ref}/auth/templates`
    : 'https://supabase.com/dashboard'
}

/**
 * EMAIL-SET-001: every email GROS itself sends, and the one picked as people
 * get it. The account emails are sent by Supabase, so their subject and
 * design are copied from here into its own page.
 */
export function GrosEmailsScreen({
  open,
  app,
  supabase,
  sends
}: {
  open: string
  app: string
  supabase?: string
  sends: boolean
}) {
  const email = grosEmails.find((e) => e.key === open) ?? grosEmails[0]!
  const built = email.build(app)
  const shown = withSampleWords(built, app)
  return (
    <div className="grid items-start gap-[var(--space-6)] xl:grid-cols-[280px_minmax(0,1fr)]">
      <nav
        aria-label="Emails"
        className="flex flex-col gap-[var(--space-6)] xl:sticky xl:top-[var(--space-6)]"
      >
        {grosEmailGroups.map((group) => (
          <div key={group.name} className="flex flex-col gap-[var(--space-2)]">
            <h2 className="type-label text-[var(--stone)]">{group.name}</h2>
            <ul className="flex flex-col">
              {group.emails.map((e) => (
                <li key={e.key}>
                  <Link
                    href={`/admin/gros-emails?email=${e.key}` as Route}
                    scroll={false}
                    aria-current={e.key === email.key ? 'page' : undefined}
                    className={cn(
                      'type-body block rounded-[var(--radius-sm)] px-[var(--space-3)] py-[var(--space-2)]',
                      e.key === email.key
                        ? 'bg-[var(--lime)] font-semibold'
                        : 'hover:bg-[var(--mist)]'
                    )}
                  >
                    {e.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <Card label={email.name}>
        <div className="flex flex-col gap-[var(--space-5)]">
          <div className="flex flex-col gap-[var(--space-1)]">
            <h2 className="type-heading">{built.subject}</h2>
            <p className="type-body text-[var(--stone)]">{email.when}</p>
          </div>
          {email.supabase ? (
            <div className="flex flex-col gap-[var(--space-3)]">
              <p className="type-body">
                Supabase sends this one. Paste both into{' '}
                <a
                  href={templatesPage(supabase)}
                  target="_blank"
                  rel="noreferrer"
                  className="underline"
                >
                  its email templates
                </a>
                , under <strong>{email.supabase}</strong>, and press Save there.
              </p>
              <div className="flex flex-wrap gap-[var(--space-3)]">
                <CopyButton
                  key={`subject-${email.key}`}
                  text={built.subject}
                  label="Copy subject"
                  className={buttonClasses('outline', 'row')}
                />
                <CopyButton
                  key={`design-${email.key}`}
                  text={built.html}
                  label="Copy design"
                  className={buttonClasses('outline', 'row')}
                />
              </div>
            </div>
          ) : null}
          {sends ? (
            <ActionButton
              key={`test-${email.key}`}
              action={sendTestEmail}
              label="Send a test to me"
              kind="outline"
              size="row"
              fields={{ email: email.key }}
            />
          ) : email.supabase ? null : (
            <p className="type-body">
              Not sent yet. Set EMAIL_PROVIDER_API_KEY and EMAIL_FROM in Vercel,
              then redeploy.
            </p>
          )}
          <iframe
            key={email.key}
            title={`${email.name}, as people get it`}
            srcDoc={shown.html
              .replace(/<link rel="stylesheet"[^>]*>/, '')
              .replace('</head>', previewFont(app))}
            // No scripts. The same origin, so the app's font may load.
            sandbox="allow-same-origin"
            referrerPolicy="no-referrer"
            className="h-[920px] w-full rounded-[var(--radius-sm)] border-0 bg-[var(--mist)]"
          />
        </div>
      </Card>
    </div>
  )
}
