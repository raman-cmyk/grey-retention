import type { Route } from 'next'
import Link from 'next/link'
import { ActionButton } from '@/components/gros/action'
import { Card } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import type { StoreControls } from './store-controls-data'
import type { KlaviyoHealth } from './data'
import {
  addStoreNote,
  openStoreTool,
  saveStoreLimits
} from './store-control-actions'
import { OpenAsSupport } from './support-screen'
import { AdminTable, ClosedForm, day, moment } from './ui'
import { dollars } from './ai-screen'
import styles from './store-controls.module.css'

export const storeSections = [
  ['overview', 'Overview'],
  ['billing', 'Usage & billing'],
  ['connections', 'Connections'],
  ['people', 'People'],
  ['activity', 'Activity']
] as const
export type StoreSection = (typeof storeSections)[number][0]
export function parseStoreSection(value?: string): StoreSection {
  return storeSections.find(([id]) => id === value)?.[0] ?? 'overview'
}
export function StoreNavigation({
  storeId,
  section
}: {
  storeId: string
  section: StoreSection
}) {
  return (
    <nav className={styles.navigation} aria-label="Store sections">
      {storeSections.map(([id, label]) => (
        <Link
          key={id}
          href={`/admin/clients/${storeId}?section=${id}` as Route}
          aria-current={section === id ? 'page' : undefined}
        >
          {label}
        </Link>
      ))}
    </nav>
  )
}
export function StoreTools({
  storeId,
  canOpen,
  active
}: {
  storeId: string
  canOpen: boolean
  active: boolean
}) {
  return (
    <Card label="Workspace tools">
      <div className={styles.section}>
        <h2 className="type-heading">Workspace tools</h2>
        {canOpen ? (
          <div className={styles.tools}>
            {(
              [
                ['home', 'Open workspace'],
                ['brand', 'Brand info'],
                ['images', 'Images'],
                ['offers', 'Offers'],
                ['campaigns', 'Campaigns'],
                ['results', 'Results'],
                ['popups', 'Popups']
              ] as const
            ).map(([tool, label]) => (
              <ActionButton
                key={tool}
                action={openStoreTool}
                label={label}
                kind={tool === 'home' ? 'main' : 'outline'}
                size="row"
                fields={{ store: storeId, tool }}
              />
            ))}
          </div>
        ) : active ? (
          <OpenAsSupport store={storeId} />
        ) : (
          <p className={styles.hint}>
            The store is paused. Reopen it to open its workspace.
          </p>
        )}
      </div>
    </Card>
  )
}
export function StoreOverview({
  controls,
  storeId,
  canOpen,
  active
}: {
  controls: StoreControls | null
  storeId: string
  canOpen: boolean
  active: boolean
}) {
  return (
    <>
      <StoreTools storeId={storeId} canOpen={canOpen} active={active} />
      {controls ? (
        <Card label="Workspace snapshot">
          <div className={styles.section}>
            <div className={styles.heading}>
              <h2 className="type-heading">Workspace snapshot</h2>
              <Link
                href={`/admin/clients/${storeId}?section=activity` as Route}
              >
                View activity
              </Link>
            </div>
            <dl className={styles.facts}>
              <div>
                <dt>Brand</dt>
                <dd>{controls.brand?.name ?? 'Not set'}</dd>
              </div>
              <div>
                <dt>Website</dt>
                <dd>{controls.brand?.domain || 'Not set'}</dd>
              </div>
              <div>
                <dt>Brand review</dt>
                <dd>
                  {!controls.brand
                    ? 'Not started'
                    : controls.brand.approvedRevision ===
                        controls.brand.revision
                      ? 'Current version approved'
                      : 'Needs review'}
                </dd>
              </div>
              <div>
                <dt>Recent jobs</dt>
                <dd>{controls.jobs.length}</dd>
              </div>
              <div>
                <dt>Working</dt>
                <dd>
                  {
                    controls.jobs.filter((j) =>
                      ['queued', 'leased', 'running', 'retry_wait'].includes(
                        j.status
                      )
                    ).length
                  }
                </dd>
              </div>
              <div>
                <dt>Failed jobs</dt>
                <dd>
                  {controls.jobs.filter((j) => j.status === 'failed').length}
                </dd>
              </div>
            </dl>
          </div>
        </Card>
      ) : (
        <ControlsUnavailable />
      )}
    </>
  )
}
export function ControlsUnavailable() {
  return (
    <Card label="Store controls">
      <p role="status" className={styles.hint}>
        Store diagnostics are unavailable. Refresh status to try again.
      </p>
    </Card>
  )
}
export function StoreLimits({
  controls,
  isSuper
}: {
  controls: StoreControls | null
  isSuper: boolean
}) {
  if (!controls) return <ControlsUnavailable />
  const c = controls.cycle
  return (
    <Card label="Cycle limits">
      <div className={styles.section}>
        <div className={styles.heading}>
          <h2 className="type-heading">Cycle limits</h2>
          {c ? (
            <span className={styles.hint}>Renews {day(c.endsAt)}</span>
          ) : null}
        </div>
        {c ? (
          <>
            <dl className={styles.facts}>
              <div>
                <dt>Free credits used</dt>
                <dd>{dollars(c.usedMicro)}</dd>
              </div>
              <div>
                <dt>On hold for running work</dt>
                <dd>{dollars(c.reservedMicro)}</dd>
              </div>
              <div>
                <dt>Free credits</dt>
                <dd>{dollars(c.allocationMicro)}</dd>
              </div>
              <div>
                <dt>A day at most</dt>
                <dd>{dollars(c.dailyMicro)}</dd>
              </div>
              <div>
                <dt>Emails started</dt>
                <dd>{c.emailsUsed}</dd>
              </div>
              <div>
                <dt>Email limit</dt>
                <dd>{c.emailLimit ?? 'Unlimited'}</dd>
              </div>
            </dl>
            {isSuper ? (
              <ClosedForm label="Change cycle limits">
                <ActionButton
                  action={saveStoreLimits}
                  label="Save cycle limits"
                  fields={{
                    store: controls.storeId,
                    cycle: c.id,
                    shownAllocation: String(c.allocationMicro),
                    shownDaily: String(c.dailyMicro),
                    shownEmails: c.emailLimit?.toString() ?? ''
                  }}
                >
                  <div
                    key={`${c.id}:${c.allocationMicro}:${c.dailyMicro}:${c.emailLimit}`}
                    className={styles.formGrid}
                  >
                    <Field
                      label="Free credits this cycle, USD"
                      name="allocation"
                      inputMode="decimal"
                      required
                      defaultValue={(c.allocationMicro / 1_000_000).toFixed(2)}
                    />
                    <Field
                      label="Free credits a day at most, USD"
                      name="daily"
                      inputMode="decimal"
                      required
                      defaultValue={(c.dailyMicro / 1_000_000).toFixed(2)}
                    />
                    <Field
                      label="Emails this cycle (empty: unlimited)"
                      name="emails"
                      inputMode="numeric"
                      defaultValue={c.emailLimit?.toString() ?? ''}
                    />
                  </div>
                  <Field
                    label="Reason"
                    name="reason"
                    required
                    minLength={3}
                    maxLength={300}
                  />
                  <p className={styles.hint}>
                    Applies to this cycle. Existing usage and the renewal date
                    stay the same.
                  </p>
                </ActionButton>
              </ClosedForm>
            ) : null}
          </>
        ) : (
          <p className={styles.hint}>
            No active cycle. Assign a plan below to initialize its limits.
          </p>
        )}
      </div>
    </Card>
  )
}
export function StoreConnectionHealth({
  health,
  storeId,
  canOpen
}: {
  health: KlaviyoHealth[number] | null
  storeId: string
  canOpen: boolean
}) {
  return (
    <Card label="Klaviyo health">
      <div className={styles.section}>
        <div className={styles.heading}>
          <h2 className="type-heading">Klaviyo</h2>
          <fieldset disabled={!canOpen}>
            <ActionButton
              action={openStoreTool}
              label="Connection settings"
              kind="outline"
              size="row"
              fields={{ store: storeId, tool: 'connections' }}
            />
          </fieldset>
        </div>
        {!health ? (
          <p role="status" className={styles.hint}>
            Connection diagnostics are unavailable. Refresh status to try again.
          </p>
        ) : (
          <>
            <dl className={styles.facts}>
              <div>
                <dt>Connection</dt>
                <dd>
                  {health.key?.status === 'active'
                    ? 'Key saved'
                    : health.key?.status === 'revoked'
                      ? 'Disconnected'
                      : 'Not connected'}
                </dd>
              </div>
              <div>
                <dt>Last verified</dt>
                <dd>{day(health.key?.checkedAt)}</dd>
              </div>
              <div>
                <dt>History</dt>
                <dd>
                  {health.history?.state.replaceAll('_', ' ') ?? 'Not read'}
                </dd>
              </div>
              <div>
                <dt>History read</dt>
                <dd>{day(health.history?.readAt)}</dd>
              </div>
              <div>
                <dt>Sent campaigns read</dt>
                <dd>{health.history?.sent ?? '—'}</dd>
              </div>
              <div>
                <dt>Flows read</dt>
                <dd>{health.history?.flows ?? '—'}</dd>
              </div>
              <div>
                <dt>Drafts created, 30 days</dt>
                <dd>{health.drafts.drafted}</dd>
              </div>
              <div>
                <dt>Drafts refused, 30 days</dt>
                <dd>{health.drafts.refused}</dd>
              </div>
            </dl>
            {health.key?.missingScopes.length ? (
              <p className={styles.attention}>
                Missing access: {health.key.missingScopes.join(', ')}
              </p>
            ) : null}
            {health.history?.reason ? (
              <p className={styles.hint}>{health.history.reason}</p>
            ) : null}
            {health.lastFailure ? (
              <p className={styles.attention}>
                Last failure: {health.lastFailure.kind.replaceAll('.', ' ')} ·{' '}
                {health.lastFailure.error ??
                  health.lastFailure.class ??
                  'Unavailable'}{' '}
                · {day(health.lastFailure.at)}
              </p>
            ) : null}
            {health.drafts.lastRefusal ? (
              <p className={styles.attention}>{health.drafts.lastRefusal}</p>
            ) : null}
          </>
        )}
      </div>
    </Card>
  )
}
export function StoreJobs({ controls }: { controls: StoreControls | null }) {
  if (!controls) return <ControlsUnavailable />
  return (
    <Card label="Store jobs">
      <div className={styles.section}>
        <h2 className="type-heading">Recent jobs</h2>
        <AdminTable
          label="Store jobs"
          empty="No recent jobs."
          columns={[
            { label: 'Job', width: 'minmax(0,2fr)' },
            { label: 'State' },
            { label: 'Attempts' },
            { label: 'Updated' },
            { label: 'Issue' }
          ]}
          rows={controls.jobs.map((j) => ({
            key: j.id,
            cells: [
              j.kind.replaceAll('.', ' '),
              j.status.replaceAll('_', ' '),
              String(j.attempt),
              day(j.updatedAt),
              j.errorCode ?? '—'
            ]
          }))}
        />
      </div>
    </Card>
  )
}
export function StoreNotes({ controls }: { controls: StoreControls | null }) {
  if (!controls) return null
  return (
    <Card label="Internal notes">
      <div className={styles.section}>
        <div className={styles.heading}>
          <h2 className="type-heading">Internal notes</h2>
          <ClosedForm label="Add note">
            <ActionButton
              action={addStoreNote}
              label="Save note"
              fields={{ store: controls.storeId }}
            >
              <label className="gros-field-label" htmlFor="store-note">
                Note
              </label>
              <textarea
                id="store-note"
                name="note"
                required
                minLength={3}
                maxLength={2000}
                rows={4}
                className="gros-input w-full"
              />
            </ActionButton>
          </ClosedForm>
        </div>
        {controls.notes.length ? (
          <ol className={styles.notes}>
            {controls.notes.map((note) => (
              <li key={note.id}>
                <p>{note.body}</p>
                <span>
                  {note.actor ?? 'Admin'} · {moment(note.createdAt)}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className={styles.hint}>No internal notes.</p>
        )}
      </div>
    </Card>
  )
}
