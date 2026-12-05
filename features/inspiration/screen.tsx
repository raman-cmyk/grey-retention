import type { Route } from 'next'
import { Suspense } from 'react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { ChevronDown, Users } from 'lucide-react'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink, buttonClasses } from '@/components/gros/button'
import { ListRow, RowList } from '@/components/gros/list-row'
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
import { hideBrand } from './actions'
import { FollowForm } from './follow-form'
import { BrowseFilters } from './browse-filters'
import { EmailGallery, type GalleryEmail } from './email-gallery'
import {
  emailsPerPage,
  shownOf,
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
              <div className="grid grid-cols-1 gap-8 pt-7 lg:grid-cols-2">
                <FollowedCard view={view} />
                <SuggestionsCard view={view} />
              </div>
            </details>
          </div>
          <EmailsCard view={view} timezone={timezone} previews={previews} />
        </>
      )}
    </AppPage>
  )
}

/** A brand's first letter in a thumbnail-sized tile (it has no picture). */
function BrandThumb({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="gros-thumb type-heading flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--mist)] text-[var(--stone)]"
    >
      {name.trim().charAt(0).toUpperCase() || '?'}
    </span>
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

const perWeek = (n: number) =>
  n < 1 ? 'less than one a week' : `${Math.round(n)} a week`

function FollowedCard({ view }: { view: InspirationView }) {
  const title = 'Brands you follow'
  return (
    <section aria-label={title}>
      <div className="flex flex-col gap-[var(--space-5)]">
        {/* Stop's answer stays when its row leaves (ActionAnswers). */}
        <ActionAnswers>
          <h2 className="type-heading">{title}</h2>
          {view.unread.includes('library') ? (
            <p className="type-body text-[var(--stone)]">
              The brands you follow could not be read just now. Open Inspiration
              again in a minute.
            </p>
          ) : view.tracked.length === 0 ? (
            <p className="type-body text-[var(--stone)]">
              No brands followed yet.
            </p>
          ) : (
            <RowList label={title}>
              {view.tracked.map((t) => {
                const summary = view.summaries[t.domain]
                return (
                  <ListRow
                    key={t.subscriptionId}
                    thumbnail={<BrandThumb name={t.label} />}
                    title={t.label}
                    wrap
                    details={[
                      t.label === t.domain ? '' : t.domain,
                      t.emails === 1 ? '1 email' : `${t.emails} emails`,
                      summary ? `Sends ${perWeek(summary.perWeek)}` : '',
                      // In words, for everyone: these are not email statuses.
                      followWords[t.status],
                      t.sample ? 'Sample' : ''
                    ]}
                    end={
                      view.owner ? (
                        <ActionButton
                          action={stopTracking}
                          label="Stop"
                          kind="outline"
                          size="row"
                          fields={{
                            subscription: t.subscriptionId,
                            revision: String(t.revision),
                            domain: t.domain
                          }}
                        />
                      ) : null
                    }
                  />
                )
              })}
            </RowList>
          )}
          {view.owner && !view.unread.includes('library') ? (
            view.slotsLeft > 0 ? (
              <FollowForm />
            ) : (
              <p className="type-caption text-[var(--stone)]">
                You follow {view.limit} brands, the most at a time. Stop one to
                follow another.
              </p>
            )
          ) : null}
        </ActionAnswers>
      </div>
    </section>
  )
}

function SuggestionsCard({ view }: { view: InspirationView }) {
  const title = 'Brands like yours'
  return (
    <section aria-label={title}>
      <div className="flex flex-col gap-[var(--space-5)]">
        {/* Hide's and Follow's answers stay when the row leaves. */}
        <ActionAnswers>
          <h2 className="type-heading">{title}</h2>
          {view.unread.includes('suggestions') ? (
            <p className="type-body text-[var(--stone)]">
              Suggestions could not be read just now. Open Inspiration again in
              a minute.
            </p>
          ) : view.suggestions.length === 0 ? (
            <p className="type-body text-[var(--stone)]">
              No suggestions yet. They come from brands of your industry that
              send newsletters.
            </p>
          ) : (
            <RowList label={title}>
              {view.suggestions.map((s) => (
                <ListRow
                  key={s.captureId}
                  thumbnail={<BrandThumb name={s.name} />}
                  title={s.name}
                  wrap
                  details={[s.domain, s.reason]}
                  end={
                    view.owner ? (
                      <div className="flex flex-wrap items-center gap-[var(--space-2)]">
                        {s.followable && view.slotsLeft > 0 ? (
                          <ActionButton
                            action={trackDomain}
                            label="Follow"
                            kind="outline"
                            size="row"
                            fields={{ domain: s.domain }}
                          />
                        ) : null}
                        <ActionButton
                          action={hideBrand}
                          label="Hide"
                          kind="quiet"
                          size="row"
                          fields={{ capture: s.captureId, name: s.name }}
                        />
                      </div>
                    ) : null
                  }
                />
              ))}
            </RowList>
          )}
        </ActionAnswers>
      </div>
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
        : 'The latest emails from brands you follow, ready to inspire your next campaign.'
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
