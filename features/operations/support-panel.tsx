import type { Route } from 'next'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { ErrorState } from '@/components/gros/states'
import { Status } from '@/components/gros/status'
import { SelectField, TextAreaField } from '@/features/admin/fields'
import { readStores, readTeam } from '@/features/admin-console/data'
import { FilterLinks, moment } from '@/features/admin-console/ui'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { cn } from '@/lib/utils'
import { operationAction } from './actions'

/** A question's kind and state, in words. */
const ticketWords: Record<string, string> = {
  support: 'Support',
  feedback: 'Feedback',
  open: 'Open',
  in_progress: 'In progress',
  closed: 'Closed'
}
/** A request's state as the store reads it: a reply can promise a plan. */
const requestWords: Record<string, string> = {
  in_progress: 'Planned',
  closed: 'Done'
}
const ticketWord = (value: string) => ticketWords[value] ?? value
const stateWord = (kind: string, state: string) =>
  (kind === 'feedback' ? requestWords[state] : undefined) ?? ticketWord(state)
const shown = 50

/**
 * The stores' support questions, for the platform admins: who asked, the
 * whole conversation and a reply that can change its state. Those waiting
 * for GROS stand first. Members ask and reply on Settings (UI-SETd).
 */
export async function SupportPanel({ closed = false }: { closed?: boolean }) {
  await requireRequestContext('admin')
  const db = await createClient()
  if (!db) return null
  const [tickets, stores, team] = await Promise.all([
    db
      .from('support_tickets')
      .select('*')
      .in('state', closed ? ['closed'] : ['open', 'in_progress'])
      .order('updated_at', { ascending: false })
      .limit(shown),
    readStores(),
    readTeam()
  ])
  const messages = tickets.data?.length
    ? await db
        .from('support_messages')
        .select('*')
        .in(
          'ticket_id',
          tickets.data.map((t) => t.id)
        )
        .order('created_at')
    : { data: [], error: null }
  if (tickets.error || messages.error)
    return (
      <ErrorState
        title="Support did not open"
        reason="The questions could not be read. Reload the page to try again."
        action={
          <ButtonLink href={'/admin/support' as Route} label="Try again" />
        }
      />
    )
  const admins = new Set(team?.admins.map((a) => a.profileId))
  const rows = [...(tickets.data ?? [])].sort(
    (a, b) => Number(b.state === 'open') - Number(a.state === 'open')
  )
  return (
    <Card label="Support">
      <div className="flex flex-col gap-[var(--space-5)]">
        <FilterLinks
          label="Questions"
          items={[
            { label: 'Open', href: '/admin/support', here: !closed },
            {
              label: 'Closed',
              href: '/admin/support?show=closed',
              here: closed
            }
          ]}
        />
        <ActionAnswers>
          {rows.length ? (
            <ul
              aria-label="Support threads"
              className="flex flex-col gap-[var(--space-4)]"
            >
              {rows.map((t) => {
                const store = stores?.find((s) => s.id === t.tenant_id)
                return (
                  <li
                    key={t.id}
                    className="gros-tile flex flex-col gap-[var(--space-4)] rounded-[var(--radius-md)] bg-[var(--mist)]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-[var(--space-3)]">
                      <div className="flex min-w-0 flex-col gap-[var(--space-1)]">
                        <h3 className="type-body-strong break-words">
                          {t.subject}
                        </h3>
                        <p className="type-caption text-[var(--stone)]">
                          {ticketWord(t.kind)} · {stateWord(t.kind, t.state)} ·{' '}
                          <Link
                            href={`/admin/clients/${t.tenant_id}` as Route}
                            className="underline underline-offset-4"
                          >
                            {store?.name ?? 'Open the store'}
                          </Link>
                        </p>
                      </div>
                      {t.state === 'open' ? <Status kind="needs_you" /> : null}
                    </div>
                    <ul
                      aria-label={`Messages: ${t.subject}`}
                      className="flex flex-col gap-[var(--space-3)]"
                    >
                      {messages.data
                        ?.filter((m) => m.ticket_id === t.id)
                        .map((m) => {
                          // The one who asked is the store, also when an
                          // admin is on that store's team.
                          const ours =
                            m.actor_id !== t.creator_id &&
                            admins.has(m.actor_id)
                          return (
                            <li
                              key={m.id}
                              className={cn(
                                'flex max-w-[75%] flex-col gap-[var(--space-1)] rounded-[var(--radius-md)] px-[var(--space-4)] py-[var(--space-3)]',
                                ours
                                  ? 'self-end bg-[var(--lime-soft)]'
                                  : 'self-start bg-[var(--white)]'
                              )}
                            >
                              <span className="type-body break-words whitespace-pre-wrap">
                                {m.body}
                              </span>
                              <span className="type-caption text-[var(--stone)]">
                                {ours ? 'GROS' : 'Store'} ·{' '}
                                {moment(m.created_at)}
                              </span>
                            </li>
                          )
                        })}
                    </ul>
                    <ActionButton
                      // A new revision starts a clean form.
                      key={t.revision}
                      action={operationAction}
                      label="Send reply"
                      spokenLabel={t.subject}
                      size="row"
                      fields={{
                        surface: 'admin',
                        kind: 'reply_ticket',
                        tenant: t.tenant_id,
                        id: t.id,
                        revision: String(t.revision)
                      }}
                    >
                      <TextAreaField
                        label="Your reply"
                        name="body"
                        rows={2}
                        onTile
                      />
                      <div className="max-w-[260px]">
                        <SelectField
                          label="After this reply"
                          name="state"
                          defaultValue={
                            t.kind === 'support' && t.state === 'open'
                              ? 'in_progress'
                              : t.state
                          }
                          onTile
                          options={['open', 'in_progress', 'closed'].map(
                            (s) => ({ value: s, label: stateWord(t.kind, s) })
                          )}
                        />
                      </div>
                    </ActionButton>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="type-body text-[var(--stone)]">
              {closed
                ? 'No closed questions yet.'
                : 'No store is waiting for an answer.'}
            </p>
          )}
        </ActionAnswers>
        {rows.length === shown ? (
          <p className="type-caption text-[var(--stone)]">
            These are the {shown} latest.
          </p>
        ) : null}
      </div>
    </Card>
  )
}
