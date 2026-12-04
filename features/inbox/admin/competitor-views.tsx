import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { Card } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import { ListRow, RowList } from '@/components/gros/list-row'
import { Status } from '@/components/gros/status'
import { SelectField } from '@/features/admin/fields'
import { inboxAdminAction } from './actions'
import type {
  AdminEmail,
  BestPick,
  Collector,
  FollowedBrand,
  InboxSender
} from './competitors'
import type { DirectoryBrand } from './data'
import type { ObserverBrandsData } from './observer-brands'
import { NichePicker, nicheWords } from './views'

/** A day and time in words, in UTC: 4 Dec 2026, 14:05. */
const when = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'UTC'
      }).format(new Date(iso)) + ' UTC'
    : 'never'

const day = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC'
      }).format(new Date(iso))
    : '—'

const count = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`

const formatWord = { design: 'Design', text: 'Text' } as const

/** The collector's lines, in words. Pure, for tests. */
export function collectorWords(c: Collector, now = Date.now()) {
  const inbox =
    c.inbox === 'gmail'
      ? `Gmail: ${c.address}`
      : c.inbox === 'sample'
        ? `The sample inbox (${c.address}): sample emails only`
        : `Not set up: ${c.reason}`
  const paused = c.pausedUntil && Date.parse(c.pausedUntil) > now
  return [
    inbox,
    c.observer
      ? 'Grey Observer’s Sheet decides which emails stores see: every email of a brand its people rate Exemplary'
      : 'Grey Observer’s Sheet is off: only sample brands can be followed',
    `Last read ${when(c.lastReadAt)}`,
    paused
      ? `Paused until ${when(c.pausedUntil)} after Gmail refused its login`
      : c.lastError
        ? `Last read failed (${c.lastError})`
        : ''
  ].filter(Boolean)
}

/**
 * The collector inbox (GROS-INS-003): which inbox the sweep reads, how its
 * last read went, and Sync now. Its login is set in the server's settings
 * (Vercel), never here.
 */
export function CollectorCard({ collector }: { collector: Collector }) {
  const title = 'Collector inbox'
  return (
    <Card label={title}>
      <div className="flex flex-col gap-[var(--space-5)]">
        <ActionAnswers>
          <h2 className="type-heading">{title}</h2>
          <ul className="flex flex-col gap-[var(--space-1)]">
            {collectorWords(collector).map((line) => (
              <li key={line} className="type-body break-words">
                {line}
              </li>
            ))}
          </ul>
          <p className="type-caption text-[var(--stone)]">
            The inbox is read by itself every few minutes. Its login (the Gmail
            address and app password) lives in the server settings in Vercel:
            INBOX_IMAP_USER and INBOX_IMAP_APP_PASSWORD.
          </p>
          {collector.inbox === 'unset' ? null : (
            <ActionButton
              action={inboxAdminAction}
              label="Sync now"
              kind="outline"
              fields={{ kind: 'sync_now' }}
            />
          )}
        </ActionAnswers>
      </div>
    </Card>
  )
}

/**
 * The real brands stores follow or asked for (GROS-INS-002/003): requests
 * first, with which stores asked and since when, and how many emails
 * Observer's people approved.
 */
export function BrandRequests({ requests }: { requests: FollowedBrand[] }) {
  const asked = requests.filter((r) => r.status === 'pending').length
  const title = `Brands stores asked for (${asked} waiting)`
  return (
    <Card label="Brands stores asked for">
      <div className="flex flex-col gap-[var(--space-5)]">
        <h2 className="type-heading">{title}</h2>
        <p className="type-body text-[var(--stone)]">
          A store asks for a brand by following it. Grey Observer signs up to it
          from its Sheet (the GROS requests tab); its emails reach stores once
          its people rate the brand Exemplary.
        </p>
        {requests.length === 0 ? (
          <p className="type-body text-[var(--stone)]">
            No store follows or asked for a real brand yet.
          </p>
        ) : (
          <RowList label="Brands stores follow">
            {requests.map((r) => (
              <ListRow
                key={r.captureId}
                thumbnail={null}
                title={r.name}
                wrap
                details={[
                  r.name === r.domain ? '' : r.domain,
                  r.status === 'pending'
                    ? `Requested ${day(r.requestedAt)}`
                    : 'Signed up',
                  count(r.approved, 'approved email', 'approved emails'),
                  r.stores.length
                    ? `Followed by ${r.stores.map((s) => `${s.name} (since ${day(s.since)})`).join(', ')}`
                    : ''
                ]}
                end={
                  r.status === 'pending' ? (
                    <Status kind="working" word="Requested" />
                  ) : r.approved === 0 ? (
                    <Status kind="working" word="Waiting" />
                  ) : null
                }
              />
            ))}
          </RowList>
        )}
      </div>
    </Card>
  )
}

/** An email's Design or Text in words, with the team's correction. */
const typeWords = (email: AdminEmail) =>
  !email.corrected
    ? formatWord[email.format]
    : email.format === email.rule
      ? `${formatWord[email.format]} (set by the team)`
      : `${formatWord[email.format]} (corrected; the rule says ${formatWord[email.rule]})`

/**
 * One email's tile: what it is, and the team's three tools on one row; the
 * best pick's reason opens only when asked for (a native disclosure).
 */
function EmailTile({ email }: { email: AdminEmail }) {
  const name = `“${email.subject}”`
  return (
    <li className="gros-tile flex flex-col gap-[var(--space-4)] rounded-[var(--radius-md)] bg-[var(--mist)]">
      <div className="flex flex-col gap-[var(--space-1)]">
        <h3 className="type-body-strong break-words">{email.subject}</h3>
        <p className="type-caption break-words text-[var(--stone)]">
          {[
            email.brand,
            email.sender ? `Sent by ${email.sender}` : '',
            day(email.receivedAt),
            typeWords(email),
            email.sample ? 'Sample' : '',
            email.removed ? 'Removed from Inspiration' : ''
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {email.pick ? (
          <p className="type-caption break-words">{`Best pick: ${email.pick}`}</p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-end gap-[var(--space-5)]">
        <ActionButton
          action={inboxAdminAction}
          label="Save type"
          kind="outline"
          size="row"
          spokenLabel={`Save type: ${name}`}
          fields={{ kind: 'email_format', email: email.id }}
        >
          <SelectField
            label="Design or Text"
            name="format"
            required
            onTile
            defaultValue={email.corrected ? email.format : 'rule'}
            options={[
              {
                value: 'rule',
                label: `By the rule (${formatWord[email.rule]})`
              },
              { value: 'design', label: 'Design' },
              { value: 'text', label: 'Text' }
            ]}
          />
        </ActionButton>
        {email.pick ? (
          <ActionButton
            action={inboxAdminAction}
            label="Unpick"
            kind="quiet"
            size="row"
            spokenLabel={`Unpick: ${name}`}
            fields={{ kind: 'unpick', email: email.id }}
          />
        ) : null}
        <ActionButton
          action={inboxAdminAction}
          label={email.removed ? 'Restore' : 'Remove from Inspiration'}
          kind={email.removed ? 'outline' : 'quiet'}
          size="row"
          spokenLabel={`${email.removed ? 'Restore' : 'Remove from Inspiration'}: ${name}`}
          confirm={
            email.removed
              ? undefined
              : 'Remove this email? No store sees it and no email is built from it. You can restore it.'
          }
          fields={{
            kind: 'email_removed',
            email: email.id,
            removed: email.removed ? '0' : '1'
          }}
        />
      </div>
      {email.removed ? null : (
        <details className="flex flex-col gap-[var(--space-3)]">
          <summary className="type-body-strong cursor-pointer">
            {email.pick
              ? 'Change why it is a best pick'
              : 'Make it a best pick'}
          </summary>
          <div className="pt-[var(--space-3)]">
            <ActionButton
              action={inboxAdminAction}
              label="Save best pick"
              kind="outline"
              size="row"
              spokenLabel={`Save best pick: ${name}`}
              fields={{ kind: 'best_pick', email: email.id }}
            >
              <Field
                label="Why it is a best pick (one sentence)"
                name="note"
                required
                maxLength={200}
                defaultValue={email.pick ?? ''}
                placeholder="One offer, one button, nothing else."
                autoComplete="off"
                onPage
              />
            </ActionButton>
          </div>
        </details>
      )}
    </li>
  )
}

/**
 * The latest competitor emails (GROS-INS-003): correct Design or Text,
 * make one a best pick with why, or remove one from every store's
 * Inspiration (and from the emails a build may follow).
 */
export function RecentEmails({ emails }: { emails: AdminEmail[] }) {
  const title = 'Latest competitor emails'
  return (
    <Card label={title}>
      <div className="flex flex-col gap-[var(--space-5)]">
        <ActionAnswers>
          <h2 className="type-heading">{title}</h2>
          {emails.length === 0 ? (
            <p className="type-body text-[var(--stone)]">No emails yet.</p>
          ) : (
            <ul
              aria-label="Competitor emails"
              className="grid grid-cols-1 gap-[var(--space-3)] xl:grid-cols-2"
            >
              {emails.map((e) => (
                <EmailTile key={e.id} email={e} />
              ))}
            </ul>
          )}
        </ActionAnswers>
      </div>
    </Card>
  )
}

/** GROS best picks (GROS-INS-003): what every store sees, and why. */
export function BestPicks({ picks }: { picks: BestPick[] }) {
  const title = `GROS best picks (${picks.length})`
  return (
    <Card label="GROS best picks">
      <div className="flex flex-col gap-[var(--space-5)]">
        <ActionAnswers>
          <h2 className="type-heading">{title}</h2>
          {picks.length === 0 ? (
            <p className="type-body text-[var(--stone)]">
              No best picks yet. Pick one from the latest emails.
            </p>
          ) : (
            <RowList label="Best picks">
              {picks.map((p) => (
                <ListRow
                  key={p.emailId}
                  thumbnail={null}
                  title={p.subject}
                  wrap
                  details={[
                    p.brand,
                    `Why: ${p.note}`,
                    `Picked ${day(p.pickedAt)}`,
                    p.sample ? 'Sample' : ''
                  ]}
                  end={
                    <ActionButton
                      action={inboxAdminAction}
                      label="Unpick"
                      kind="quiet"
                      size="row"
                      spokenLabel={`Unpick: “${p.subject}”`}
                      fields={{ kind: 'unpick', email: p.emailId }}
                    />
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

/**
 * Every sender domain the inbox has seen (GROS-INS-003), newest first: its
 * emails, those waiting for a brand, and the brands they went to. A sender
 * with waiting emails can be given its brand here.
 */
export function SenderRegistry({
  senders,
  brands
}: {
  senders: InboxSender[]
  brands: DirectoryBrand[]
}) {
  const title = `Senders (${senders.length})`
  return (
    <Card label="Senders">
      <div className="flex flex-col gap-[var(--space-5)]">
        <ActionAnswers>
          <h2 className="type-heading">{title}</h2>
          {senders.length === 0 ? (
            <p className="type-body text-[var(--stone)]">
              The inbox has no emails yet.
            </p>
          ) : (
            <RowList label="Sender domains">
              {senders.map((s) => {
                // Sample senders go to sample brands only, real to real
                // (the database checks it too).
                const choices = brands.filter((b) => b.sample === s.sample)
                return (
                  <ListRow
                    key={s.sender}
                    thumbnail={null}
                    title={s.sender}
                    wrap
                    details={[
                      count(s.emails, 'email', 'emails'),
                      s.waiting ? `${s.waiting} waiting for a brand` : '',
                      `Last ${day(s.lastAt)}`,
                      s.brands.length
                        ? `Goes to ${s.brands.join(', ')}`
                        : 'No brand yet',
                      s.sample ? 'Sample' : ''
                    ]}
                    end={
                      s.waiting && choices.length ? (
                        <ActionButton
                          action={inboxAdminAction}
                          label="Assign"
                          kind="outline"
                          size="row"
                          spokenLabel={`Assign: ${s.sender}`}
                          fields={{ kind: 'assign_sender', sender: s.sender }}
                        >
                          <SelectField
                            label={`Brand for ${s.sender}`}
                            name="brand"
                            required
                            defaultValue=""
                            options={[
                              {
                                value: '',
                                label: 'Choose a brand',
                                disabled: true
                              },
                              ...choices.map((b) => ({
                                value: b.id,
                                label: `${b.name} (${b.domain})`
                              }))
                            ]}
                          />
                        </ActionButton>
                      ) : null
                    }
                  />
                )
              })}
            </RowList>
          )}
        </ActionAnswers>
      </div>
    </Card>
  )
}

/**
 * The approved emails GROS does not hold yet, and what to do, in words.
 * Null when every approved email is in. Pure, for tests.
 */
export function missingWords(data: ObserverBrandsData | null) {
  if (data?.state !== 'ready') return null
  const missing = data.brands.reduce(
    (n, b) => n + Math.max(0, b.approved - b.collected),
    0
  )
  return missing
    ? `${count(missing, 'approved email is', 'approved emails are')} not read by GROS yet. Press Sync now (Collector inbox) to read them. If Sync now reads none of them, check that the Collector inbox shows Grey Observer’s Gmail.`
    : null
}

/**
 * Every brand Grey Observer's people rate Exemplary, straight from the
 * Sheet (owner request, 4 Dec 2026), even before GROS holds any of its
 * emails: how many emails the Sheet approves and how many of those GROS
 * has read, and its niche. Saving a niche adds the brand to GROS if it is
 * not there yet; stores of that niche then see its emails under Your
 * niche. `null` is a database that could not be read.
 */
export function ObserverBrands({ data }: { data: ObserverBrandsData | null }) {
  const brands = data?.state === 'ready' ? data.brands : []
  const label = 'Brands rated Exemplary in the Observer Sheet'
  const title = data?.state === 'ready' ? `${label} (${brands.length})` : label
  const missing = missingWords(data)
  return (
    <Card label={label}>
      <div className="flex flex-col gap-[var(--space-5)]">
        <h2 className="type-heading">{title}</h2>
        {!data ? (
          <p className="type-body text-[var(--stone)]">
            What GROS holds of these brands could not be read just now. Reload
            the page to try again.
          </p>
        ) : data.state === 'off' ? (
          <p className="type-body text-[var(--stone)]">
            Grey Observer’s Sheet is off, so no real brand reaches stores. Turn
            it on in Vercel with OBSERVER_SOURCE=sheet.
          </p>
        ) : data.state === 'unavailable' ? (
          <p className="type-body text-[var(--stone)]">
            The Observer Sheet could not be read just now. Reload the page to
            try again.
          </p>
        ) : (
          <>
            <p className="type-body text-[var(--stone)]">
              Choose each brand’s niche. Stores in that niche see its emails
              under Your niche; stores that follow it see them under Your
              competitors.
            </p>
            {missing ? <p className="type-body">{missing}</p> : null}
            {brands.length === 0 ? (
              <p className="type-body text-[var(--stone)]">
                No brand is rated Exemplary in the Sheet yet.
              </p>
            ) : (
              <RowList label="Exemplary brands">
                {brands.map((b) => (
                  <ListRow
                    key={b.domain}
                    thumbnail={null}
                    title={b.name}
                    wrap
                    details={[
                      b.name === b.domain ? '' : b.domain,
                      `${count(b.approved, 'email', 'emails')} approved in the Sheet`,
                      `${b.collected} read by GROS`,
                      b.inGros ? nicheWords(b.niche) : 'Not in GROS yet'
                    ]}
                    end={<NichePicker brand={b} />}
                  />
                ))}
              </RowList>
            )}
          </>
        )}
      </div>
    </Card>
  )
}
