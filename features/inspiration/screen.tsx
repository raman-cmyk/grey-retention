import type { Route } from 'next'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink, buttonClasses } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { ListRow, RowList } from '@/components/gros/list-row'
import { AppPage, CardRow } from '@/components/gros/nav'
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
import { OriginalEmailPreview } from './original-email-preview'
import { FollowForm } from './follow-form'
import {
  emailsPerPage,
  shownOf,
  type InspirationSelection,
  type InspirationView
} from './read-model'

/**
 * Inspiration (UI-INSa): the brands the workspace follows, brands like the
 * store to follow or hide, and the latest emails to build from, on the
 * GROS components. Following, stopping and hiding are the owner's; staff
 * see the same screen without them. A part that cannot be read says so and
 * the others still show; when nothing can be read, the page is one error
 * with Try again.
 */
export function InspirationScreen({
  view,
  timezone,
  uploads = false,
  library = false
}: {
  view: InspirationView
  timezone: string
  /** DES-ENGINE-003: "Add your own email" is on (`DESIGN_UPLOAD_COPY`). */
  uploads?: boolean
  /** DES-ENGINE-004b: Scratch from the block library is on (`DESIGN_LIBRARY_SCRATCH`). */
  library?: boolean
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
          <CardRow>
            <FollowedCard view={view} />
            <SuggestionsCard view={view} />
          </CardRow>
          <EmailsCard view={view} timezone={timezone} />
          {uploads ? <OwnEmailsCard /> : null}
          {library ? <LibraryCard /> : null}
        </>
      )}
    </AppPage>
  )
}

const inspirationHref: Route = '/inspiration'
const addOwnHref: Route = '/inspiration/add'

/** DES-ENGINE-003: the workspace's own uploaded emails live on their page. */
function OwnEmailsCard() {
  const title = 'Your own emails'
  return (
    <Card label={title}>
      <div className="flex flex-col items-start gap-[var(--space-5)]">
        <h2 className="type-heading">{title}</h2>
        <ButtonLink href={addOwnHref} label="Add your own email" />
      </div>
    </Card>
  )
}

const libraryHref: Route = '/inspiration/library'

/**
 * DES-ENGINE-004b: the block library GROS builds Scratch emails from: the
 * layouts of the emails here and of your own, each in your brand's look.
 */
function LibraryCard() {
  const title = 'Block library'
  return (
    <Card label={title}>
      <div className="flex flex-col items-start gap-[var(--space-5)]">
        <h2 className="type-heading">{title}</h2>
        <p className="type-body">
          The layouts GROS builds your Scratch emails from, taken from the
          emails above and your own, shown in your brand’s look.
        </p>
        <ButtonLink href={libraryHref} label="See the layouts" />
      </div>
    </Card>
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
    <Card label={title}>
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
    </Card>
  )
}

function SuggestionsCard({ view }: { view: InspirationView }) {
  const title = 'Brands like yours'
  return (
    <Card label={title}>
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
    </Card>
  )
}

/** When an email arrived, in the store's own time: Mon 16 Nov. */
function arrived(iso: string, timezone: string) {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return ''
  try {
    return at.toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: timezone
    })
  } catch {
    return at.toISOString().slice(0, 10)
  }
}

/** The page's address for a selection; the defaults are left out. */
export function selectionHref(selection: InspirationSelection): Route {
  const params = new URLSearchParams()
  if (selection.source !== 'competitors') params.set('source', selection.source)
  if (selection.show !== 'all') params.set('show', selection.show)
  if (selection.brand) params.set('brand', selection.brand)
  if (selection.shown && selection.shown > emailsPerPage)
    params.set('shown', String(selection.shown))
  const query = params.toString()
  return (query ? `${inspirationHref}?${query}` : inspirationHref) as Route
}

/** One choice of a filter: a pill link, lime when it is the current one. */
function FilterLink({
  href,
  label,
  current
}: {
  href: Route
  label: string
  current: boolean
}) {
  return (
    <Link
      href={href}
      aria-current={current ? 'true' : undefined}
      className={buttonClasses(current ? 'lime' : 'outline', 'row')}
    >
      {label}
    </Link>
  )
}

function Filters({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-[var(--space-2)]">
      {children}
    </nav>
  )
}

const formatWord = { design: 'Design', text: 'Text' } as const
const showWords = { all: 'All', design: 'Design', text: 'Text' } as const

/** A choice of a filter starts again at the first page. */
const choose = (
  selection: InspirationSelection,
  change: Partial<InspirationSelection>
) => selectionHref({ ...selection, ...change, shown: undefined })

/** Whose emails: in words, for the filter and the empty list. */
const sourceWords = (view: InspirationView) => ({
  competitors: 'Your competitors',
  niche: view.niche ? `Your niche: ${view.niche}` : 'Your niche',
  picks: 'GROS best picks'
})

function EmailsCard({
  view,
  timezone
}: {
  view: InspirationView
  timezone: string
}) {
  const title = 'Latest emails'
  const { selection } = view
  const filtered = selection.show !== 'all' || !!selection.brand
  const words = sourceWords(view)
  const unread =
    selection.source === 'niche'
      ? view.unread.includes('niche') || view.unread.includes('suggestions')
      : selection.source === 'picks'
        ? view.unread.includes('picks')
        : view.unread.includes('library')
  return (
    <Card label={title}>
      <div className="flex flex-col gap-[var(--space-5)]">
        {/* Follow's answer stays when the email leaves. */}
        <ActionAnswers>
          <h2 className="type-heading">{title}</h2>
          {/* GROS-INS-002/003: whose emails, which kind, which brand. */}
          <Filters label="Whose emails">
            {(['competitors', 'niche', 'picks'] as const).map((source) => (
              <FilterLink
                key={source}
                href={choose(selection, { source, brand: null })}
                label={words[source]}
                current={selection.source === source}
              />
            ))}
          </Filters>
          <Filters label="Kind of email">
            {(['all', 'design', 'text'] as const).map((show) => (
              <FilterLink
                key={show}
                href={choose(selection, { show })}
                label={showWords[show]}
                current={selection.show === show}
              />
            ))}
          </Filters>
          {view.brands.length > 1 || selection.brand ? (
            <Filters label="Brand">
              <FilterLink
                href={choose(selection, { brand: null })}
                label="All brands"
                current={!selection.brand}
              />
              {view.brands.map((b) => (
                <FilterLink
                  key={b.domain}
                  href={choose(selection, { brand: b.domain })}
                  label={b.name}
                  current={selection.brand === b.domain}
                />
              ))}
            </Filters>
          ) : null}
          {selection.source === 'picks' ? (
            <p className="type-body text-[var(--stone)]">
              Emails our team picked by hand as the best of other brands, each
              with why. Brands like yours come first.
            </p>
          ) : null}
          {unread ? (
            <p className="type-body text-[var(--stone)]">
              The emails could not be read just now. Open Inspiration again in a
              minute.
            </p>
          ) : view.emails.length === 0 ? (
            <p className="type-body text-[var(--stone)]">
              {filtered
                ? 'No emails match these choices. Choose All to see every email.'
                : selection.source === 'niche'
                  ? `No emails from brands like yours yet. As our team adds brands${view.niche ? ` in ${view.niche}` : ' of your industry'} and rates them Exemplary, their emails appear here.`
                  : selection.source === 'picks'
                    ? 'No best picks yet. Our team picks the best emails by hand, and they appear here.'
                    : // Only the owner follows brands.
                      view.owner
                      ? 'No emails yet. Follow a brand and its emails arrive here.'
                      : 'No emails yet.'}
            </p>
          ) : (
            <>
              <ul
                aria-label={title}
                className="grid grid-cols-1 gap-[var(--space-5)] md:grid-cols-2 xl:grid-cols-3"
              >
                {view.emails.map((item) => (
                  <EmailCard
                    key={`${item.source}-${item.id}`}
                    item={item}
                    view={view}
                    timezone={timezone}
                  />
                ))}
              </ul>
              {view.more > 0 ? (
                <div>
                  {/* The page stays where it is; the next emails follow. */}
                  <Link
                    href={selectionHref({
                      ...selection,
                      shown: shownOf(selection) + emailsPerPage
                    })}
                    scroll={false}
                    className={buttonClasses('outline', 'row')}
                  >
                    {`Show more (${view.more} more)`}
                  </Link>
                </div>
              ) : null}
            </>
          )}
        </ActionAnswers>
      </div>
    </Card>
  )
}

/**
 * One email of the grid (GROS-INS-003): the top of its picture, large; or,
 * without one, the start of its words. Then its subject, who sent it, Design
 * or Text, when, a best pick's reason, and its one action.
 */
function EmailCard({
  item,
  view,
  timezone
}: {
  item: LibraryItem
  view: InspirationView
  timezone: string
}) {
  const followed = view.followed.includes(item.domain ?? '')
  // UI-USE: Create email follows an email of a brand the workspace follows
  // (its tagged sections); an email the owner added has none, so it gets no
  // button here. A brand of the niche or a best pick is followed first
  // (GROS-INS-002).
  const usable =
    item.source === 'competitor' &&
    (view.selection.source === 'competitors' || followed)
  const action = !view.owner ? null : usable ? (
    <ButtonLink
      href={referenceHref(item) as Route}
      label="Use this design"
      kind="outline"
      size="row"
    />
  ) : view.selection.source !== 'competitors' &&
    item.domain &&
    view.slotsLeft > 0 ? (
    <ActionButton
      action={trackDomain}
      label="Follow"
      kind="outline"
      size="row"
      spokenLabel={`Follow: ${item.from || item.domain}`}
      fields={{ domain: item.domain }}
    />
  ) : null
  return (
    <li className="flex flex-col gap-[var(--space-3)]">
      {item.original ? (
        <OriginalEmailPreview html={item.original.html} title={item.title} />
      ) : item.screenshot ? (
        // The email's full width from its top: a long one is cut at the
        // bottom, a short one is never cropped at the sides.
        <div className="h-[24rem] w-full overflow-hidden rounded-[var(--radius-md)] bg-[var(--white)]">
          {/* eslint-disable-next-line @next/next/no-img-element -- a signed, stored picture, sized by CSS */}
          <img
            src={item.screenshot.url}
            alt={`Screenshot of ${item.title}`}
            loading="lazy"
            width={item.screenshot.width}
            height={item.screenshot.height}
            className="block h-auto w-full"
          />
        </div>
      ) : (
        <div
          aria-hidden
          className="type-caption h-[24rem] w-full overflow-hidden rounded-[var(--radius-md)] bg-[var(--mist)] p-[var(--space-4)] break-words whitespace-pre-line text-[var(--ink-soft)]"
        >
          {item.text.slice(0, 900)}
        </div>
      )}
      <div className="flex flex-col gap-[var(--space-1)]">
        <p className="type-body-strong break-words">{item.title}</p>
        <p className="type-caption break-words text-[var(--stone)]">
          {[
            item.from,
            formatWord[item.format],
            arrived(item.at, timezone),
            item.source === 'import' ? 'Added by you' : '',
            item.sample ? 'Sample' : ''
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {item.note ? (
          <p className="type-caption break-words">{`Why we picked it: ${item.note}`}</p>
        ) : null}
      </div>
      {action ? <div>{action}</div> : null}
    </li>
  )
}
