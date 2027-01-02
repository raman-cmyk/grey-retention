import type { Route } from 'next'
import { createClient } from '@/lib/supabase/server'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { ListRow, RowList } from '@/components/gros/list-row'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { ErrorState } from '@/components/gros/states'
import { Status } from '@/components/gros/status'
import { AdminTable, Two, moment } from '@/features/admin-console/ui'
import { z } from 'zod'
import type { ReactNode } from 'react'
import { modelsInUseNow, retirementWatch } from '@/features/ai/retirement-watch'
import { liveSwitches } from './live-switches'

/**
 * The admin Operations page's cards (UI-ADM): GROS white cards of rows
 * and tiles. A line that needs the admin carries the Needs you pill; the
 * rest say their state in words.
 */
function OpsCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card label={title}>
      <div className="flex flex-col gap-[var(--space-5)]">
        <h2 className="type-heading">{title}</h2>
        {children}
      </div>
    </Card>
  )
}

/** A line of words in a card: a fact, or what is not there yet. */
function Quiet({ children }: { children: ReactNode }) {
  return <p className="type-body break-words text-[var(--stone)]">{children}</p>
}

/** A row with no thumbnail and nothing to press: its words and a pill. */
function FactRow({
  title,
  details,
  needsYou = false,
  status
}: {
  title: string
  details: string[]
  needsYou?: boolean
  status?: ReactNode
}) {
  return (
    <ListRow
      thumbnail={null}
      title={title}
      details={details}
      wrap
      end={needsYou ? <Status kind="needs_you" /> : (status ?? null)}
    />
  )
}

/** The Operations page can try again: the address it reloads. */
const operationsHref = '/admin/operations' as const

/**
 * Owner pick #83: the models the app would call now, and when their
 * providers shut them down (whole UTC days). Its own card: it needs no
 * database, so it shows even when the diagnostics cannot be read.
 */
export async function RetirementWatchPanel() {
  await requireRequestContext('admin')
  const lines = retirementWatch(
    modelsInUseNow(),
    new Date().toISOString().slice(0, 10)
  )
  return (
    <OpsCard title="Model retirement watch">
      {lines.length ? (
        <RowList label="Models in use">
          {lines.map((l) => (
            <FactRow
              key={l.name}
              title={l.name}
              details={[l.detail]}
              needsYou={l.state !== 'ok'}
            />
          ))}
        </RowList>
      ) : (
        <Quiet>
          No AI model is in use: GROS’s agents run on the fake, and the older
          email rewriting is off.
        </Quiet>
      )}
    </OpsCard>
  )
}
/** The state has its own column: "Off: sample data." reads "Sample data.". */
const withoutState = (detail: string) => {
  const rest = detail.replace(/^(On|Off): /, '')
  return rest.charAt(0).toUpperCase() + rest.slice(1)
}
/**
 * OPS-LIVE: which live switches the live app has on (its Vercel settings),
 * in plain words; never a value. Needs no database.
 */
export async function LiveSwitchesPanel() {
  await requireRequestContext('admin')
  const order = { attention: 0, off: 1, on: 2 }
  const switches = liveSwitches().toSorted(
    (a, b) => order[a.state] - order[b.state]
  )
  const count = (state: keyof typeof order) =>
    switches.filter((s) => s.state === state && !s.unseen).length
  return (
    <OpsCard title="Go-live switches">
      <Quiet>
        {[
          count('attention')
            ? `${count('attention')} ${count('attention') === 1 ? 'needs' : 'need'} a fix`
            : null,
          `${count('off')} off`,
          `${count('on')} on`
        ]
          .filter(Boolean)
          .join(', ')}
        . They are set in Vercel.
      </Quiet>
      <AdminTable
        label="Go-live switches"
        empty="No switches."
        columns={[
          { label: 'Switch', width: 'minmax(0,1.3fr)' },
          { label: 'State', width: '120px' },
          { label: 'What it means', width: 'minmax(0,3fr)' }
        ]}
        rows={switches.map((s) => ({
          key: s.label,
          cells: [
            <span key="l" className="type-body-strong">
              {s.label}
            </span>,
            s.state === 'attention' ? (
              <Status key="s" kind="needs_you" />
            ) : s.unseen ? (
              'Not known'
            ) : s.state === 'on' ? (
              'On'
            ) : (
              'Off'
            ),
            <span key="d" className="type-caption text-[var(--stone)]">
              {withoutState(s.detail)}
            </span>
          ]
        }))}
      />
    </OpsCard>
  )
}
/** Only what this page shows; the command returns more. */
const diagnostics = z.object({
  tenants: z.array(z.object({ id: z.uuid(), name: z.string() })),
  jobs: z.array(
    z.object({
      id: z.uuid(),
      tenant_id: z.uuid(),
      kind: z.string(),
      status: z.string(),
      attempt: z.number(),
      error_code: z.string().nullable(),
      updated_at: z.string()
    })
  )
})

const jobWords: Record<string, string> = {
  queued: 'Queued',
  leased: 'Starting',
  running: 'Running',
  retry_wait: 'Retrying',
  succeeded: 'Succeeded',
  failed: 'Failed',
  cancelled: 'Cancelled'
}
const atWork = ['queued', 'leased', 'running', 'retry_wait']
/** "brand.read_site" as "Brand read site". */
const jobName = (kind: string) => {
  const words = kind.replaceAll(/[._]/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * The latest background jobs of every store: failed and working ones as
 * rows, the finished ones as a number. States and codes only: no job
 * input, provider payload or secret is read here.
 */
export async function JobsPanel() {
  await requireRequestContext('admin')
  const db = await createClient()
  if (!db) return null
  const r = await db.rpc('operator_diagnostics')
  const data = diagnostics.safeParse(r.data)
  if (r.error || !data.success)
    return (
      <ErrorState
        title="Background jobs did not open"
        reason="The jobs could not be read. Reload the page to try again."
        action={<ButtonLink href={operationsHref} label="Try again" />}
      />
    )
  const { tenants, jobs } = data.data
  const open = [
    ...jobs.filter((j) => j.status === 'failed'),
    ...jobs.filter((j) => atWork.includes(j.status))
  ]
  const finished = jobs.length - open.length
  return (
    <OpsCard title="Background jobs">
      {jobs.length ? (
        <Quiet>
          {`${finished} of the latest ${jobs.length} finished`}
          {open.length ? '' : ', none failed'}
        </Quiet>
      ) : null}
      {open.length || !jobs.length ? (
        <AdminTable
          label="Failed and working jobs"
          empty="No jobs yet."
          columns={[
            { label: 'Job', width: 'minmax(0,2fr)' },
            { label: 'Store', width: 'minmax(0,1.5fr)' },
            { label: 'State', width: 'minmax(0,2fr)' },
            { label: 'Last change', width: 'minmax(0,1.5fr)' }
          ]}
          rows={open.map((j) => ({
            key: j.id,
            cells: [
              jobName(j.kind),
              <Link
                key="s"
                href={`/admin/clients/${j.tenant_id}?section=activity` as Route}
                className="underline underline-offset-4"
              >
                {tenants.find((t) => t.id === j.tenant_id)?.name ?? 'Store'}
              </Link>,
              <Two
                key="t"
                main={jobWords[j.status] ?? j.status}
                sub={[
                  `${j.attempt} ${j.attempt === 1 ? 'try' : 'tries'}`,
                  j.error_code ? `code ${j.error_code}` : null
                ]
                  .filter(Boolean)
                  .join(' · ')}
              />,
              moment(j.updated_at)
            ]
          }))}
        />
      ) : null}
    </OpsCard>
  )
}
