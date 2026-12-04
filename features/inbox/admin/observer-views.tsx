import { Card } from '@/components/gros/card'
import { ListRow, RowList } from '@/components/gros/list-row'
import { Status } from '@/components/gros/status'
import { observerAlias } from '../addresses'
import type { DirectoryBrand } from './data'
import type { ObserverStatus } from './observer-status'
import { NichePicker, nicheWords } from './views'

const when = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat('en-GB', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'UTC'
      }).format(new Date(iso)) + ' UTC'
    : 'not yet'

const plural = (n: number, one: string, many = one + 's') =>
  `${n} ${n === 1 ? one : many}`

/** What a failed Gmail check needs, in plain words. */
export function checkProblem(code: string): string {
  switch (code) {
    case 'observer_all_mail_hidden':
      return 'Gmail does not show “All Mail” to GROS, so no approved email can be found. In the Observer Gmail open Settings → See all settings → Labels, and tick “Show in IMAP” for All Mail.'
    case 'imap_auth_failed':
      return 'Gmail refused the login. Check INBOX_IMAP_USER and its app password (INBOX_IMAP_APP_PASSWORD) in Vercel.'
    case 'observer_sheet_unavailable':
      return 'GROS could not read the Observer Sheet. Check that the GROS service account still has access to it.'
    case 'imap_timeout':
    case 'imap_unavailable':
      return 'Gmail did not answer in time. The next run tries again.'
    case 'observer_message_not_approved':
      return 'A rating changed in the Sheet while GROS was fetching that email. The next run checks it again.'
    default:
      return `The last check stopped (${code}). The next run tries again.`
  }
}

/**
 * GROS-OBS-002: where Inspiration's emails come from. The Sheet's approved
 * emails (Exemplary with a reviewer), how many reached GROS, and the last
 * Gmail check, with what to do when it failed.
 */
export function ObserverSourceCard({ status }: { status: ObserverStatus }) {
  const title = 'From the Observer Sheet'
  const brands = status.sheet.state === 'read' ? status.sheet.brands : []
  const approved = brands.reduce((n, b) => n + b.approved, 0)
  const imported = brands.reduce((n, b) => n + b.imported, 0)
  const waiting = approved - imported
  const { check } = status
  return (
    <Card label={title}>
      <div className="flex flex-col gap-[var(--space-3)]">
        <div className="flex flex-wrap items-center justify-between gap-[var(--space-3)]">
          <h2 className="type-heading">{title}</h2>
          {check.error || status.sheet.state === 'failed' ? (
            <Status kind="needs_you" />
          ) : waiting > 0 ? (
            <Status kind="working" word="Importing" />
          ) : null}
        </div>
        <p className="type-body">
          Only emails a person rated Exemplary, with their name, come into GROS.
          Grey Observer subscribes to every brand; nothing else in the Gmail
          inbox is read.
        </p>
        {status.sheet.state === 'failed' ? (
          <p className="type-body-strong">
            GROS could not read the Observer Sheet just now. Reload the page to
            try again.
          </p>
        ) : approved === 0 ? (
          <p className="type-body-strong">
            No email is approved yet. Rate an email or a brand Exemplary in the
            Sheet and add your name; it comes in on the next check.
          </p>
        ) : (
          <p className="type-body-strong">
            {plural(approved, 'email')} approved in the Sheet (
            {plural(brands.length, 'brand')}). In GROS: {imported}.
            {waiting > 0
              ? ` ${waiting} still to come: each scheduled run fetches more from Gmail.`
              : ''}
          </p>
        )}
        <p className="type-caption text-[var(--stone)]">
          Last Gmail check: {when(check.at)}
          {check.more && !check.error ? ' (continues on the next run)' : ''}
        </p>
        {check.error ? (
          <p className="type-body">{checkProblem(check.error)}</p>
        ) : null}
        {check.notFound ? (
          <p className="type-body">
            {plural(
              check.notFound,
              'approved email was',
              'approved emails were'
            )}{' '}
            not in the Observer Gmail on the last check (deleted, or received by
            another Gmail account). They are skipped.
          </p>
        ) : null}
      </div>
    </Card>
  )
}

export type SheetDirectoryRow = Pick<
  DirectoryBrand,
  'domain' | 'name' | 'niche' | 'aliasSlug' | 'lastEmailAt'
> & { approved: number; imported: number; inGros: boolean }

/**
 * The Sheet's brands with the real brands GROS already holds, one row
 * each, so no brand has to be added by hand. Pure.
 */
export function sheetDirectory(
  status: ObserverStatus,
  brands: DirectoryBrand[]
): SheetDirectoryRow[] {
  const sheet = status.sheet.state === 'read' ? status.sheet.brands : []
  const held = new Map(
    brands.filter((b) => !b.sample).map((b) => [b.domain, b])
  )
  const rows: SheetDirectoryRow[] = sheet.map((s) => {
    const brand = held.get(s.domain)
    held.delete(s.domain)
    return {
      domain: s.domain,
      name: brand?.name ?? s.domain,
      niche: brand?.niche ?? null,
      aliasSlug: brand?.aliasSlug ?? observerAlias(s.domain),
      lastEmailAt: brand?.lastEmailAt ?? null,
      approved: s.approved,
      imported: s.imported,
      inGros: !!brand
    }
  })
  // Brands GROS holds that the Sheet no longer approves (a downgrade):
  // their emails are hidden from stores, the brand stays for its niche.
  for (const brand of held.values())
    rows.push({
      domain: brand.domain,
      name: brand.name,
      niche: brand.niche,
      aliasSlug: brand.aliasSlug,
      lastEmailAt: brand.lastEmailAt,
      approved: 0,
      imported: 0,
      inGros: true
    })
  return rows
}

/**
 * GROS-OBS-002: the brand directory when the Sheet is the source. Every
 * brand with an approved email is listed by itself; the one thing to do
 * here is give each brand its niche, which decides the stores that see its
 * emails under "Your niche".
 */
export function SheetBrandDirectory({ rows }: { rows: SheetDirectoryRow[] }) {
  const title = `Brands (${rows.length})`
  return (
    <Card label={title}>
      <div className="flex flex-col gap-[var(--space-5)]">
        <div className="flex flex-col gap-[var(--space-1)]">
          <h2 className="type-heading">{title}</h2>
          <p className="type-body text-[var(--stone)]">
            Brands with emails approved in the Sheet appear here by themselves.
            Give each one its niche: stores in that niche then see its emails.
          </p>
        </div>
        {rows.length === 0 ? (
          <p className="type-body text-[var(--stone)]">
            No brand yet. They appear once an email is approved in the Sheet.
          </p>
        ) : (
          <RowList label="Brands from the Observer Sheet">
            {rows.map((row) => (
              <ListRow
                key={row.domain}
                thumbnail={null}
                title={row.name}
                wrap
                details={[
                  row.domain,
                  `${row.approved} approved in the Sheet`,
                  `${row.imported} in GROS`,
                  nicheWords(row.niche),
                  row.inGros
                    ? `Last email ${when(row.lastEmailAt)}`
                    : 'Not in GROS yet'
                ]}
                end={<NichePicker brand={row} />}
              />
            ))}
          </RowList>
        )}
      </div>
    </Card>
  )
}
