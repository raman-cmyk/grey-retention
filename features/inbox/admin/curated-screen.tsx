import { NavigationLink as Link } from '@/components/gros/navigation-link'
import type { Route } from 'next'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { Button, buttonClasses } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import { OriginalEmailPreview } from '@/features/inspiration/original-email-preview'
import { inboxAdminAction } from './actions'
import { BrandRequests, EmailActions } from './competitor-views'
import type { CuratedAdminData } from './curated-data'
import {
  adminEmailsPerPage,
  filterCuratedBrands,
  type CuratedSelection
} from './curated-model'
import { CuratedRefresh } from './curated-refresh'
import { CuratedNicheForm } from './curated-niche-form'

function href(selection: Partial<CuratedSelection>): Route {
  const params = new URLSearchParams()
  if (selection.view && selection.view !== 'brands')
    params.set('view', selection.view)
  if (selection.search) params.set('q', selection.search)
  if (selection.brand) params.set('brand', selection.brand)
  if (selection.needsNiche) params.set('niche', 'missing')
  if (selection.emailState && selection.emailState !== 'active')
    params.set('state', selection.emailState)
  if (selection.page && selection.page > 1)
    params.set('page', String(selection.page))
  return `/admin/inbox${params.size ? '?' + params : ''}` as Route
}
const age = (iso: string | null) => {
  if (!iso) return 'Not yet'
  const days = Math.max(
    0,
    Math.floor((Date.now() - Date.parse(iso)) / 86_400_000)
  )
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : `${days} days ago`
}

/** One place for curated brands and their emails; setup noise stays elsewhere. */
export function CuratedInboxScreen({
  data,
  selection
}: {
  data: CuratedAdminData
  selection: CuratedSelection
}) {
  const missing = data.brands.filter((b) => !b.niche).length
  const brands = filterCuratedBrands(data.brands, selection)
  return (
    <>
      <CuratedRefresh />
      <Card label="Competitor inbox">
        <div className="flex flex-col gap-[var(--space-6)]">
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div className="flex flex-col gap-2">
              <h2 className="type-heading">Subscribed brands</h2>
              <p className="type-body text-[var(--stone)]">
                {data.brands.length} brands · {missing} need a niche ·{' '}
                {data.totalEmails} emails
              </p>
              {data.manualConnected === false ? (
                <p
                  role="alert"
                  className="type-caption text-[var(--signal-ink)]"
                >
                  The manual signup mailbox is not connected. Add its Gmail
                  address and app password in the private server settings to
                  receive emails.
                </p>
              ) : null}
              <p className="type-caption text-[var(--stone)]">
                {data.collector.address ?? 'Collector not connected'} · Last
                synced {age(data.collector.lastReadAt).toLowerCase()}
              </p>
              {data.collector.lastError || data.collector.inbox === 'unset' ? (
                <p
                  role="alert"
                  className="type-caption text-[var(--signal-ink)]"
                >
                  The inbox connection needs attention.{' '}
                  <Link href="/admin/operations" className="underline">
                    Check operations
                  </Link>
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {data.sheetUrl ? (
                <a
                  href={data.sheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonClasses('quiet', 'row')}
                >
                  Open rating Sheet
                </a>
              ) : null}
              <ActionButton
                action={inboxAdminAction}
                label="Sync now"
                kind="outline"
                size="row"
                fields={{ kind: 'sync_now' }}
              />
            </div>
          </div>
          <nav
            aria-label="Competitor inbox views"
            className="flex flex-wrap gap-6"
          >
            {(
              [
                ['brands', `Brands (${data.brands.length})`],
                ['emails', `Emails (${data.totalEmails})`],
                ['requests', `Requests (${data.requests.length})`]
              ] as const
            ).map(([view, label]) => (
              <Link
                key={view}
                href={href({ view })}
                aria-current={selection.view === view ? 'page' : undefined}
                className={`type-body-strong py-2 ${selection.view === view ? 'text-[var(--forest)] underline underline-offset-8' : 'text-[var(--stone)]'}`}
              >
                {label}
              </Link>
            ))}
          </nav>
          {selection.view === 'requests' ? null : (
            <div className="flex flex-wrap items-end justify-between gap-4">
              <form
                method="get"
                action="/admin/inbox"
                className="flex max-w-lg flex-1 items-end gap-3"
              >
                <input type="hidden" name="view" value={selection.view} />
                {selection.brand ? (
                  <input type="hidden" name="brand" value={selection.brand} />
                ) : null}
                {selection.needsNiche ? (
                  <input type="hidden" name="niche" value="missing" />
                ) : null}
                {selection.emailState !== 'active' ? (
                  <input
                    type="hidden"
                    name="state"
                    value={selection.emailState}
                  />
                ) : null}
                <Field
                  label={
                    selection.view === 'brands'
                      ? 'Find a brand'
                      : 'Find an email'
                  }
                  name="q"
                  type="search"
                  defaultValue={selection.search}
                  placeholder={
                    selection.view === 'brands'
                      ? 'Brand or website'
                      : 'Subject or brand'
                  }
                  className="flex-1"
                />
                <Button label="Search" kind="quiet" size="row" type="submit" />
              </form>
              <div className="flex flex-wrap gap-4">
                {selection.view === 'brands' ? (
                  <>
                    <Link
                      href={href({ view: 'brands', search: selection.search })}
                      aria-current={!selection.needsNiche ? 'true' : undefined}
                      className="type-caption underline underline-offset-4"
                    >
                      All brands
                    </Link>
                    <Link
                      href={href({
                        view: 'brands',
                        search: selection.search,
                        needsNiche: true
                      })}
                      aria-current={selection.needsNiche ? 'true' : undefined}
                      className="type-caption underline underline-offset-4"
                    >
                      Needs niche ({missing})
                    </Link>
                  </>
                ) : (
                  (['active', 'picks', 'removed'] as const).map((state) => (
                    <Link
                      key={state}
                      href={href({ ...selection, emailState: state, page: 1 })}
                      aria-current={
                        selection.emailState === state ? 'true' : undefined
                      }
                      className="type-caption underline underline-offset-4"
                    >
                      {
                        {
                          active: 'All emails',
                          picks: 'Best picks',
                          removed: 'Removed'
                        }[state]
                      }
                    </Link>
                  ))
                )}
              </div>
            </div>
          )}
          {selection.view === 'brands' ? (
            <>
              <p className="type-caption text-[var(--stone)]">
                Subscribed brands and their incoming emails appear
                automatically. Choose a niche to show their emails to matching
                stores.
              </p>
              {!brands.length ? (
                <p className="type-body text-[var(--stone)]">
                  {data.brands.length
                    ? 'No brands match these filters.'
                    : 'No subscribed brands yet. Mark a signup Subscribed in the Sheet.'}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="type-body w-full min-w-[48rem] text-left">
                    <thead>
                      <tr className="type-caption text-[var(--stone)]">
                        <th scope="col" className="pb-4 font-medium">
                          Brand
                        </th>
                        <th scope="col" className="pb-4 font-medium">
                          Niche
                        </th>
                        <th scope="col" className="pb-4 font-medium">
                          Emails
                        </th>
                        <th scope="col" className="pb-4 font-medium">
                          Latest email
                        </th>
                        <th scope="col" className="pb-4">
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {brands.map((b) => (
                        <tr key={b.id}>
                          <th scope="row" className="py-4 pr-5 font-normal">
                            <span className="type-body-strong block">
                              {b.name}
                            </span>
                            {b.name !== b.domain ? (
                              <span className="type-caption text-[var(--stone)]">
                                {b.domain}
                              </span>
                            ) : null}
                            {!b.emails ? (
                              <span className="type-caption block text-[var(--stone)]">
                                {b.domain
                                  ? 'Waiting for emails'
                                  : 'Website missing in Sheet'}
                              </span>
                            ) : null}
                          </th>
                          <td className="py-4 pr-5">
                            {b.domain ? (
                              <CuratedNicheForm brand={b} />
                            ) : (
                              'Add website in Sheet'
                            )}
                          </td>
                          <td className="py-4 pr-5">{b.emails}</td>
                          <td className="type-caption py-4 pr-5 text-[var(--stone)]">
                            {age(b.lastEmailAt)}
                          </td>
                          <td className="py-4 text-right">
                            {b.emails ? (
                              <Link
                                href={href({ view: 'emails', brand: b.domain })}
                                className="type-caption text-[var(--forest)] underline underline-offset-4"
                              >
                                View emails
                              </Link>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : selection.view === 'emails' ? (
            <>
              {selection.brand ? (
                <p className="type-body-strong">
                  {data.brands.find((b) => b.domain === selection.brand)
                    ?.name ?? selection.brand}{' '}
                  <Link
                    href={href({ view: 'emails' })}
                    className="type-caption ml-3 text-[var(--stone)] underline"
                  >
                    Show all brands
                  </Link>
                </p>
              ) : null}
              <ActionAnswers>
                {!data.emails.length ? (
                  <p className="type-body text-[var(--stone)]">
                    No emails match this view.
                  </p>
                ) : (
                  <ul
                    aria-label="Approved competitor emails"
                    className="grid grid-cols-1 gap-6 lg:grid-cols-3"
                  >
                    {data.emails.map((e) => (
                      <li key={e.id} className="flex flex-col gap-3">
                        {e.original ? (
                          <OriginalEmailPreview
                            html={e.original.html}
                            title={e.subject}
                          />
                        ) : (
                          <div className="flex h-[24rem] items-center justify-center rounded-[var(--radius-md)] bg-[var(--mist)] p-5 text-[var(--stone)]">
                            Original preview unavailable
                          </div>
                        )}
                        <h3 className="type-body-strong break-words">
                          {e.subject}
                        </h3>
                        <p className="type-caption text-[var(--stone)]">
                          {e.brand} ·{' '}
                          {e.format === 'design' ? 'Design' : 'Text'} ·{' '}
                          {age(e.receivedAt)}
                        </p>
                        {e.pick ? (
                          <p className="type-caption">Best pick: {e.pick}</p>
                        ) : null}
                        <details>
                          <summary className="type-caption cursor-pointer text-[var(--stone)]">
                            Manage email
                          </summary>
                          <div className="pt-4">
                            <EmailActions email={e} />
                          </div>
                        </details>
                      </li>
                    ))}
                  </ul>
                )}
              </ActionAnswers>
              {data.matchingEmails > adminEmailsPerPage ? (
                <nav
                  aria-label="Email pages"
                  className="flex items-center justify-between gap-4"
                >
                  {selection.page > 1 ? (
                    <Link
                      href={href({ ...selection, page: selection.page - 1 })}
                      className="type-body underline"
                    >
                      Previous
                    </Link>
                  ) : (
                    <span />
                  )}
                  <span className="type-caption text-[var(--stone)]">
                    Page {selection.page} of{' '}
                    {Math.ceil(data.matchingEmails / adminEmailsPerPage)}
                  </span>
                  {selection.page * adminEmailsPerPage < data.matchingEmails ? (
                    <Link
                      href={href({ ...selection, page: selection.page + 1 })}
                      className="type-body underline"
                    >
                      Next
                    </Link>
                  ) : (
                    <span />
                  )}
                </nav>
              ) : null}
            </>
          ) : (
            <p className="type-caption text-[var(--stone)]">
              Brands stores asked to follow. Rate them in the Sheet when ready.
            </p>
          )}
        </div>
      </Card>
      {selection.view === 'requests' ? (
        <BrandRequests requests={data.requests} />
      ) : null}
      <div className="flex justify-end">
        <Link
          href="/admin/inbox?view=diagnostics"
          className="type-caption text-[var(--stone)] underline underline-offset-4"
        >
          Sync diagnostics
        </Link>
      </div>
    </>
  )
}
