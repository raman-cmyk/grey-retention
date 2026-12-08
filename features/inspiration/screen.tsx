import type { Route } from 'next'
import { Suspense } from 'react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { ArrowUpRight, ChevronDown, Users } from 'lucide-react'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink, buttonClasses } from '@/components/gros/button'
import { AppPage } from '@/components/gros/nav'
import { ErrorState } from '@/components/gros/states'
import {
  stopTracking,
  trackDomain
} from '@/features/library/inspirations/actions'
import type { TrackedDomain } from '@/features/library/reference-library/data'
import {
  referenceHref,
  type LibraryItem
} from '@/features/library/reference-library/model'
import { FollowForm } from './follow-form'
import { BrowseFilters } from './browse-filters'
import { EmailGallery, type GalleryEmail } from './email-gallery'
import { topicNames } from './breakdown'
import {
  emailsPerPage,
  shownOf,
  type BrandSection,
  type InspirationSelection,
  type InspirationView
} from './read-model'

const inspirationHref: Route = '/inspiration'

/** Browse first. Brand management and secondary tools stay within reach. */
export function InspirationScreen({
  view,
  timezone,
  uploads = false,
  library = false,
  previews
}: {
  view: InspirationView
  timezone: string
  uploads?: boolean
  library?: boolean
  previews?: Promise<LibraryItem[]>
}) {
  return (
    <AppPage current="inspiration" title="Inspiration">
      {view.unread.includes('library') &&
      view.unread.includes('suggestions') ? (
        <ErrorState
          title="Inspiration did not open"
          reason="We could not read the brands you follow just now. Nothing was changed. Try again in a minute."
          action={<ButtonLink href={inspirationHref} label="Try again" />}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-4 pt-3 pb-1">
            <div>
              <h2 className="type-heading text-[1.75rem]">
                Find your next email idea
              </h2>
              <p className="type-body mt-2 text-[var(--stone)]">
                Explore real emails. Find a direction. Make it yours.
              </p>
            </div>
            {uploads || library ? (
              <nav
                aria-label="Inspiration tools"
                className="flex flex-wrap gap-2"
              >
                {uploads ? (
                  <ButtonLink
                    href="/inspiration/add"
                    label="Add your own email"
                    kind="outline"
                    size="row"
                  />
                ) : null}
                {library ? (
                  <ButtonLink
                    href="/inspiration/library"
                    label="Block library"
                    kind="quiet"
                    size="row"
                  />
                ) : null}
              </nav>
            ) : null}
            <details className="group rounded-[var(--radius-md)] bg-[var(--white)] px-5 py-2 open:basis-full">
              <summary className="type-body-strong flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-3 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 [&::-webkit-details-marker]:hidden">
                <Users size={19} aria-hidden />
                <span>Manage brands</span>
                <span className="type-caption font-normal text-[var(--stone)]">
                  {view.unread.includes('library')
                    ? 'Temporarily unavailable'
                    : `${view.tracked.length} of ${view.limit} followed`}
                </span>
                <ChevronDown
                  size={18}
                  aria-hidden
                  className="ml-auto group-open:rotate-180"
                />
              </summary>
              <div className="mt-3 border-t border-[var(--line)] pt-6 pb-3">
                <FollowedCard view={view} />
              </div>
            </details>
          </div>
          <EmailsCard view={view} timezone={timezone} previews={previews} />
        </>
      )}
    </AppPage>
  )
}

/** How following a brand is going, in words (not one of the four statuses). */
const followWords: Record<TrackedDomain['status'], string> = {
  live: '',
  pending: 'Waiting for its first email',
  error: 'Its emails could not be brought in',
  // GROS-INS-002: a real brand Grey Observer is signing up to.
  requested: 'Requested: we are subscribing to its emails',
  subscribed: 'Subscribed: waiting for an email our team rates Exemplary'
}

/** A compact management list, with one website entry point for owners. */
function FollowedCard({ view }: { view: InspirationView }) {
  const title = 'Brands you follow'
  const unread = view.unread.includes('library')
  const canManage = view.owner && !unread
  return (
    <section aria-label={title}>
      <ActionAnswers>
        <div
          className={
            canManage ? 'grid gap-7 lg:grid-cols-[minmax(0,1fr)_20rem]' : ''
          }
        >
          <div className="min-w-0">
            <h2 className="type-body-strong mb-3">{title}</h2>
            {unread ? (
              <p className="type-body text-[var(--stone)]">
                The brands you follow could not be read just now. Open
                Inspiration again in a minute.
              </p>
            ) : view.tracked.length === 0 ? (
              <p className="type-body py-4 text-[var(--stone)]">
                No brands followed yet.
              </p>
            ) : (
              <ul
                aria-label={title}
                className="max-h-80 divide-y divide-[var(--line)] overflow-y-auto"
              >
                {view.tracked.map((brand) => (
                  <li
                    key={brand.subscriptionId}
                    className="flex flex-wrap items-center gap-x-5 gap-y-3 py-4 first:pt-1"
                  >
                    <div className="min-w-0 flex-1 basis-44">
                      <p className="type-body-strong break-words">
                        {brand.label}
                      </p>
                      <p className="type-caption mt-1 break-words text-[var(--stone)]">
                        {[
                          brand.label === brand.domain ? '' : brand.domain,
                          followWords[brand.status],
                          brand.sample ? 'Sample' : ''
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <Link
                      href={selectionHref({
                        source: 'competitors',
                        show: 'all',
                        brand: brand.domain
                      })}
                      aria-label={`View ${brand.emails === 1 ? '1 email' : `${brand.emails} emails`} from ${brand.label}`}
                      className="type-caption inline-flex min-h-11 items-center text-[var(--forest)] underline underline-offset-4"
                    >
                      {brand.emails === 1
                        ? '1 email'
                        : `${brand.emails} emails`}
                    </Link>
                    {view.owner ? (
                      <ActionButton
                        action={stopTracking}
                        label="Unfollow"
                        spokenLabel={brand.label}
                        kind="quiet"
                        size="row"
                        fields={{
                          subscription: brand.subscriptionId,
                          revision: String(brand.revision),
                          domain: brand.domain
                        }}
                      />
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {canManage ? (
            <div className="border-t border-[var(--line)] pt-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-7">
              <h2 className="type-body-strong mb-3">Add a brand</h2>
              {view.slotsLeft > 0 ? (
                <FollowForm compact />
              ) : (
                <p className="type-caption text-[var(--stone)]">
                  You follow {view.limit} brands, the most at a time. Unfollow
                  one to add another.
                </p>
              )}
            </div>
          ) : null}
        </div>
      </ActionAnswers>
    </section>
  )
}

/** Dates use the store's timezone. */
function arrived(iso: string, timezone: string) {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return ''
  try {
    return at.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: timezone
    })
  } catch {
    return at.toISOString().slice(0, 10)
  }
}

/** A shareable selection. Changing a filter starts at the first page. */
export function selectionHref(selection: InspirationSelection): Route {
  const params = new URLSearchParams()
  if (selection.source !== 'competitors') params.set('source', selection.source)
  if (selection.show !== 'all') params.set('show', selection.show)
  if (selection.brand) params.set('brand', selection.brand)
  if (selection.q) params.set('q', selection.q)
  if (selection.shown && selection.shown > emailsPerPage)
    params.set('shown', String(selection.shown))
  return (
    params.size ? `${inspirationHref}?${params}` : inspirationHref
  ) as Route
}
const choose = (
  selection: InspirationSelection,
  change: Partial<InspirationSelection>
) => selectionHref({ ...selection, ...change, shown: undefined })

function EmailsCard({
  view,
  timezone,
  previews
}: {
  view: InspirationView
  timezone: string
  previews?: Promise<LibraryItem[]>
}) {
  const { selection } = view
  const filtered =
    selection.show !== 'all' || !!selection.brand || !!selection.q
  const unread =
    selection.source === 'niche'
      ? view.unread.includes('niche') || view.unread.includes('suggestions')
      : selection.source === 'picks'
        ? view.unread.includes('picks')
        : view.unread.includes('library')
  const sources = {
    competitors: 'Your competitors',
    niche: 'Your niche',
    picks: 'GROS best picks'
  }
  const description =
    selection.source === 'niche'
      ? `Emails from brands${view.niche ? ` in ${view.niche}` : ' in your industry'}. Follow one to use its designs.`
      : selection.source === 'picks'
        ? 'Picked by our team, with a reason for each. Brands like yours come first.'
        : 'Each brand you follow: how it runs its emails, then its latest emails.'
  return (
    <section aria-label="Latest emails" className="flex flex-col gap-6">
      <div className="flex flex-col gap-5 rounded-[var(--radius-md)] bg-[var(--white)] p-6">
        <nav aria-label="Whose emails" className="flex flex-wrap gap-2">
          {(['competitors', 'niche', 'picks'] as const).map((source) => (
            <Link
              key={source}
              scroll={false}
              href={choose(selection, { source, brand: null })}
              aria-current={source === selection.source ? 'true' : undefined}
              className={buttonClasses(
                source === selection.source ? 'lime' : 'quiet',
                'row'
              )}
            >
              {sources[source]}
            </Link>
          ))}
        </nav>
        <p className="type-caption text-[var(--stone)]">{description}</p>
        <BrowseFilters selection={selection} brands={view.brands} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav
            aria-label="Kind of email"
            className="flex flex-wrap items-center gap-1"
          >
            {(['all', 'design', 'text'] as const).map((show) => (
              <Link
                key={show}
                scroll={false}
                href={choose(selection, { show })}
                aria-current={show === selection.show ? 'true' : undefined}
                className={buttonClasses(
                  show === selection.show ? 'lime' : 'quiet',
                  'row'
                )}
              >
                {show === 'all' ? 'All' : show === 'design' ? 'Design' : 'Text'}
              </Link>
            ))}
          </nav>
          <div className="flex flex-wrap items-center gap-3">
            {filtered ? (
              <Link
                scroll={false}
                href={choose(selection, {
                  show: 'all',
                  brand: null,
                  q: undefined
                })}
                className="type-caption text-[var(--forest)] underline underline-offset-4"
              >
                Clear filters
              </Link>
            ) : null}
            {!unread ? (
              <p role="status" className="type-caption text-[var(--stone)]">
                {view.total === 1 ? '1 email' : `${view.total} emails`}
                {selection.source !== 'picks' && view.total > 1
                  ? ' · Newest first'
                  : ''}
              </p>
            ) : null}
          </div>
        </div>
      </div>
      {unread ? (
        <div className="py-8">
          <p className="type-body text-[var(--stone)]">
            The emails could not be read just now. Open Inspiration again in a
            minute.
          </p>
          <ButtonLink
            href={selectionHref(selection)}
            label="Try again"
            kind="outline"
            size="row"
            className="mt-4"
          />
        </div>
      ) : selection.source === 'competitors' && view.sections.length ? (
        previews ? (
          <Suspense
            key={selectionHref(selection)}
            fallback={
              <BrandSections view={view} timezone={timezone} galleries={null} />
            }
          >
            <ResolvedSections
              view={view}
              timezone={timezone}
              previews={previews}
            />
          </Suspense>
        ) : (
          <BrandSections
            view={view}
            timezone={timezone}
            galleries={new Map(view.emails.map((e) => [e.id, e]))}
          />
        )
      ) : view.emails.length === 0 ? (
        <EmptyResults view={view} filtered={filtered} />
      ) : (
        <>
          {previews ? (
            <Suspense
              key={selectionHref(selection)}
              fallback={<PreviewsLoading count={view.emails.length} />}
            >
              <ResolvedGallery
                view={view}
                timezone={timezone}
                previews={previews}
              />
            </Suspense>
          ) : (
            <EmailGallery
              key={selectionHref(selection)}
              items={view.emails.map((email) =>
                galleryItem(email, view, timezone)
              )}
            />
          )}
          {view.more > 0 ? (
            <div className="flex justify-center pt-2">
              <Link
                scroll={false}
                href={selectionHref({
                  ...selection,
                  shown: shownOf(selection) + emailsPerPage
                })}
                className={buttonClasses('outline', 'row')}
              >{`Show more (${view.more} more)`}</Link>
            </div>
          ) : null}
          {view.total > view.emails.length && !view.more ? (
            <p className="type-caption text-[var(--stone)]">
              Showing the first {view.emails.length} results. Search or choose a
              brand to narrow the collection.
            </p>
          ) : null}
        </>
      )}
    </section>
  )
}

async function ResolvedSections({
  view,
  timezone,
  previews
}: {
  view: InspirationView
  timezone: string
  previews: Promise<LibraryItem[]>
}) {
  const emails = await previews
  return (
    <BrandSections
      view={view}
      timezone={timezone}
      galleries={new Map(emails.map((e) => [e.id, e]))}
    />
  )
}

/**
 * Ask GROS about one brand: opens a new chat with the question filled in.
 * The owner sends it, so nothing runs (or costs) until he does.
 */
export function askAbout(section: Pick<BrandSection, 'name' | 'domain'>) {
  const name = Array.from(section.name).slice(0, 80).join('')
  const question = `Break down ${name}'s emails (${section.domain}) for me: how often they send, the offers and designs they repeat, what seems to work, and three ideas I should borrow for my brand.`
  // The Ask GROS page keeps a question of up to 500 characters.
  const fitted = Array.from(question).slice(0, 500).join('')
  return `/gros?ask=${encodeURIComponent(fitted)}` as Route
}

/** Your competitors (INS-BRK-001): one section per followed brand. */
function BrandSections({
  view,
  timezone,
  galleries
}: {
  view: InspirationView
  timezone: string
  /** The emails with their previews, by id; null while they load. */
  galleries: Map<string, LibraryItem> | null
}) {
  return (
    <div className="flex flex-col gap-6">
      {view.sections.map((section) => (
        <BrandSectionCard
          key={section.domain}
          section={section}
          view={view}
          timezone={timezone}
          emails={
            galleries
              ? section.emails.map((e) => galleries.get(e.id) ?? e)
              : null
          }
        />
      ))}
    </div>
  )
}

function BrandSectionCard({
  section,
  view,
  timezone,
  emails
}: {
  section: BrandSection
  view: InspirationView
  timezone: string
  emails: LibraryItem[] | null
}) {
  const { breakdown } = section
  const headingId = `brand-${section.domain.replace(/[^a-z0-9]/g, '-')}`
  const facts = [
    breakdown
      ? `Last ${breakdown.windowDays} days · ${breakdown.emailsRead === 1 ? '1 email' : `${breakdown.emailsRead} emails`} read`
      : '',
    breakdown ? `Updated ${arrived(breakdown.writtenAt, timezone)}` : '',
    breakdown
      ? breakdown.source === 'ai'
        ? 'Written by GROS'
        : 'Written from the numbers'
      : ''
  ].filter(Boolean)
  return (
    <section
      aria-labelledby={headingId}
      className="flex flex-col gap-6 rounded-[var(--radius-md)] bg-[var(--white)] p-6"
    >
      <header className="flex flex-wrap items-center gap-4">
        <BrandLogo name={section.name} logo={section.logo} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h3
              id={headingId}
              className="type-heading min-w-0 [overflow-wrap:anywhere]"
            >
              {section.name}
            </h3>
            {section.sample ? (
              <span className="type-caption rounded-full bg-[var(--mist)] px-2 py-0.5">
                Sample
              </span>
            ) : null}
          </div>
          <a
            href={`https://${section.domain}`}
            target="_blank"
            rel="noopener noreferrer"
            className="type-caption inline-flex min-h-11 items-center gap-1 break-all text-[var(--forest)] underline underline-offset-4"
          >
            {section.domain}
            <ArrowUpRight size={14} aria-hidden />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
          {facts.length ? (
            <p className="type-caption text-[var(--stone)]">
              {facts.join(' · ')}
            </p>
          ) : null}
        </div>
        <Link
          href={askAbout(section)}
          aria-label={`Ask GROS about ${section.name}`}
          className={buttonClasses('main', 'row')}
        >
          Ask GROS
        </Link>
      </header>
      {breakdown ? (
        <div className="flex flex-col gap-5">
          <p className="type-body-strong max-w-4xl text-[1.125rem]">
            {breakdown.breakdown.headline}
          </p>
          <dl className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
            {breakdown.breakdown.points.map((point) => (
              <div
                key={point.topic}
                className={
                  point.topic === 'takeaway'
                    ? 'min-w-0 border-l-2 border-[var(--forest)] pl-3'
                    : 'min-w-0 border-l border-[var(--line)] pl-3'
                }
              >
                <dt className="type-label">{topicNames[point.topic]}</dt>
                <dd className="type-caption mt-1.5">{point.text}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : (
        <p className="type-body text-[var(--stone)]">
          {section.total > 0
            ? 'The breakdown of how this brand emails is written once its emails are read. It refreshes every week.'
            : followWords[section.status] ||
              'No emails from this brand yet. The breakdown follows its first emails.'}
        </p>
      )}
      {section.total > 0 ? (
        emails ? (
          <EmailGallery
            row={{
              label: `Latest emails from ${section.name}`,
              caption: (
                <span className="flex items-center gap-3">
                  <span>
                    {section.emails.length < section.total
                      ? `Latest ${section.emails.length} of ${section.total} emails`
                      : section.total === 1
                        ? '1 email'
                        : `${section.total} emails`}
                    {' · Newest first'}
                  </span>
                  {section.emails.length < section.total ? (
                    <Link
                      scroll={false}
                      href={choose(view.selection, { brand: section.domain })}
                      className="text-[var(--forest)] underline underline-offset-4"
                    >
                      See all
                    </Link>
                  ) : null}
                </span>
              )
            }}
            items={emails.map((email) => galleryItem(email, view, timezone))}
          />
        ) : (
          <div role="status" aria-label="Loading email previews">
            <p className="sr-only">Loading email previews…</p>
            <div
              aria-hidden
              className="mt-14 grid grid-cols-2 gap-4 lg:grid-cols-4 xl:grid-cols-6"
            >
              {Array.from(
                { length: Math.min(6, section.emails.length) },
                (_, index) => (
                  <div
                    key={index}
                    className="aspect-[2/5] rounded-[var(--radius-md)] bg-[var(--mist)]"
                  />
                )
              )}
            </div>
          </div>
        )
      ) : null}
    </section>
  )
}

/** The brand's logo as found on its site, else its first letter. */
function BrandLogo({ name, logo }: { name: string; logo: string | null }) {
  return (
    <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-md)] border border-[var(--line)] bg-[var(--white)]">
      {logo ? (
        // eslint-disable-next-line @next/next/no-img-element -- the brand's own logo from its site, small and as found
        <img
          src={logo}
          alt=""
          referrerPolicy="no-referrer"
          className="max-h-10 max-w-11 object-contain"
        />
      ) : (
        <span aria-hidden className="type-heading text-[var(--stone)]">
          {name.trim().charAt(0).toUpperCase() || '?'}
        </span>
      )}
    </div>
  )
}

async function ResolvedGallery({
  view,
  timezone,
  previews
}: {
  view: InspirationView
  timezone: string
  previews: Promise<LibraryItem[]>
}) {
  const emails = await previews
  return (
    <EmailGallery
      items={emails.map((email) => galleryItem(email, view, timezone))}
    />
  )
}

function PreviewsLoading({ count }: { count: number }) {
  return (
    <div role="status" aria-label="Loading email previews">
      <p className="sr-only">Loading email previews…</p>
      <div
        aria-hidden
        className="grid grid-cols-1 gap-x-4 gap-y-9 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6"
      >
        {Array.from({ length: count }, (_, index) => (
          <div
            key={index}
            className="aspect-[2/5] rounded-[var(--radius-md)] bg-[var(--white)]"
          />
        ))}
      </div>
    </div>
  )
}

function EmptyResults({
  view,
  filtered
}: {
  view: InspirationView
  filtered: boolean
}) {
  const { selection } = view
  const pending = view.tracked.some((t) => t.status !== 'live')
  return (
    <div className="flex min-h-64 flex-col items-start justify-center gap-4 px-6 py-10">
      <h3 className="type-heading">
        {filtered
          ? 'No matching emails'
          : selection.source === 'competitors' && pending
            ? 'Your brands are on their way'
            : selection.source === 'niche'
              ? 'Your niche collection is growing'
              : selection.source === 'picks'
                ? 'Best picks are on their way'
                : 'Start with a brand you love'}
      </h3>
      <p className="type-body max-w-xl text-[var(--stone)]">
        {filtered
          ? 'Try fewer search words or clear your filters to see the full collection.'
          : selection.source === 'niche'
            ? `No emails from brands like yours yet. As our team adds brands${view.niche ? ` in ${view.niche}` : ' of your industry'} and rates them Exemplary, their emails appear here.`
            : selection.source === 'picks'
              ? 'No best picks yet. Our team picks the best emails by hand, and they appear here.'
              : pending
                ? 'We are collecting emails from your requested brands. They appear here after our team reviews them. You can browse your niche while you wait.'
                : view.owner
                  ? 'No emails yet. Follow a brand and its emails arrive here.'
                  : 'No emails yet.'}
      </p>
      {filtered ? (
        <ButtonLink
          href={choose(selection, { show: 'all', brand: null, q: undefined })}
          label="Clear filters"
          kind="outline"
          size="row"
        />
      ) : selection.source !== 'niche' ? (
        <ButtonLink
          href={choose(selection, { source: 'niche', brand: null })}
          label="Explore your niche"
          kind="outline"
          size="row"
        />
      ) : (
        <ButtonLink
          href={choose(selection, { source: 'picks', brand: null })}
          label="Explore best picks"
          kind="outline"
          size="row"
        />
      )}
    </div>
  )
}

/** Keep authorization in existing server actions; explain the next step. */
function galleryItem(
  email: LibraryItem,
  view: InspirationView,
  timezone: string
): GalleryEmail {
  const followed = view.followed.includes(email.domain ?? '')
  const usable = email.source === 'competitor' && followed
  const action = !view.owner ? null : usable ? (
    <ButtonLink
      href={referenceHref(email) as Route}
      label="Use this design"
      kind="main"
      size="row"
    />
  ) : email.domain && email.source === 'competitor' && view.slotsLeft > 0 ? (
    <ActionButton
      action={trackDomain}
      label="Follow brand"
      spokenLabel={`Follow brand: ${email.from || email.domain}`}
      kind="outline"
      size="row"
      fields={{ domain: email.domain }}
    />
  ) : null
  const help = !view.owner
    ? 'Only the workspace owner can follow brands and create emails.'
    : view.unread.includes('library')
      ? 'We could not check your followed brands. Reopen Inspiration in a minute.'
      : usable
        ? 'Choose a planned campaign next. GROS adapts this design to your brand.'
        : email.source === 'import'
          ? 'Manage your uploaded emails from Add your own email.'
          : followed
            ? null
            : view.slotsLeft > 0
              ? 'Follow this brand to use its email designs. Your collection updates automatically.'
              : `You follow ${view.limit} brands. Stop one in Manage brands to follow another.`
  return {
    email,
    date: arrived(email.at, timezone),
    action,
    help,
    brandHref: email.domain
      ? choose(view.selection, { brand: email.domain, q: undefined })
      : null
  }
}
