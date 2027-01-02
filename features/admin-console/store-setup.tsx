import type { Route } from 'next'
import { Check, Circle } from 'lucide-react'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import type { AdminStore, KlaviyoHealth, StoreRow } from './data'
import type { StoreControls } from './store-controls-data'
import { klaviyoWords, onboardingWords } from './store-labels'
import { AdminTable, NotOpened, Two, day } from './ui'

/**
 * ADM-MENU-001: what a store still misses before GROS can work for it, in
 * the order it happens. `done` is null when the answer could not be read:
 * that is never shown as missing.
 */
export type SetupStep = { label: string; done: boolean | null; detail: string }

export function setupSteps(
  store: AdminStore,
  controls: StoreControls | null,
  health: KlaviyoHealth[number] | null
): SetupStep[] {
  const owners = store.members.filter(
    (m) => m.role === 'owner' && m.status === 'active' && m.accountActive
  )
  const signedIn = owners.find((m) => m.lastSignIn)
  const invite = store.invites.find((i) => i.role === 'owner')
  const key = store.klaviyo
  const missing = key?.missingScopes ?? []
  const brand = controls?.brand
  const approved = !!brand && brand.approvedRevision === brand.revision
  const history = health?.history
  return [
    {
      label: 'Owner signed in',
      done: !!signedIn,
      detail: signedIn
        ? `${signedIn.email ?? signedIn.name}, last on ${day(signedIn.lastSignIn)}`
        : owners[0]
          ? `${owners[0].email ?? owners[0].name} has never signed in`
          : invite
            ? `${invite.email} is invited${invite.expired ? ', but the invite ran out' : ''}`
            : 'No owner yet: add one under People'
    },
    {
      label: 'Klaviyo connected',
      done: key?.status === 'active' && !missing.length,
      detail:
        key?.status === 'active'
          ? missing.length
            ? `The key misses access: ${missing.join(', ')}`
            : `Checked ${day(key.checkedAt)}`
          : key
            ? 'The key was removed'
            : 'The owner adds the key in Connections'
    },
    {
      label: 'Klaviyo history read',
      done: health ? !!history?.live && history.state !== 'paused' : null,
      detail: !health
        ? 'Could not be read'
        : history
          ? `${history.sent} sent campaigns and ${history.flows} flows, ${day(history.readAt)}${!history.live ? ' (sample data)' : history.state === 'paused' ? ', then it stopped' : ''}`
          : 'Starts after Klaviyo is connected'
    },
    {
      label: 'Brand approved',
      done: controls ? approved : null,
      detail: !controls
        ? 'Could not be read'
        : !brand
          ? 'The owner has not saved the store yet'
          : approved
            ? brand.name
            : `${brand.name} waits for the owner’s review`
    },
    {
      label: 'Onboarding finished',
      done: store.onboarding === 'complete',
      detail: onboardingWords[store.onboarding] ?? store.onboarding
    }
  ]
}

/** The steps, while any is still open; a ready store needs no such card. */
export function StoreSetupCard({ steps }: { steps: SetupStep[] }) {
  const open = steps.filter((s) => s.done === false).length
  if (!open) return null
  return (
    <Card label="Setup">
      <div className="flex flex-col gap-[var(--space-5)]">
        <h2 className="type-heading">
          {open} of {steps.length} setup steps left
        </h2>
        <ol
          aria-label="Setup steps"
          className="grid gap-[var(--space-4)] xl:grid-cols-5"
        >
          {steps.map((s) => (
            <li key={s.label} className="flex min-w-0 gap-[var(--space-2)]">
              {s.done ? (
                <Check
                  aria-hidden
                  size={20}
                  strokeWidth={2}
                  className="shrink-0 text-[var(--forest)]"
                />
              ) : (
                <Circle
                  aria-hidden
                  size={20}
                  strokeWidth={2}
                  className="shrink-0 text-[var(--stone)]"
                />
              )}
              <span className="flex min-w-0 flex-col">
                <span className="type-body-strong">
                  {s.label}
                  <span className="sr-only">
                    {s.done ? ': done' : s.done === null ? '' : ': not done'}
                  </span>
                </span>
                <span className="type-caption break-words text-[var(--stone)]">
                  {s.detail}
                </span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </Card>
  )
}

/** The next thing a store waits for, from the list's own facts. */
export function nextForStore(s: StoreRow): string {
  if (!s.owner)
    return s.ownerInvite ? 'Owner accepts the invite' : 'Add an owner'
  if (s.klaviyo !== 'active') return 'Connect Klaviyo'
  return 'Finish onboarding'
}

/** Active stores that have not finished onboarding, newest first. */
export function StoresSettingUp({ stores }: { stores: StoreRow[] | null }) {
  if (!stores)
    return (
      <NotOpened what="The new stores" href={'/admin/new-clients' as Route} />
    )
  const rows = stores
    .filter((s) => s.status === 'active' && s.onboarding !== 'complete')
    .toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
  return (
    <Card label="Stores setting up">
      <div className="flex flex-col gap-[var(--space-5)]">
        <h2 className="type-heading">Stores setting up</h2>
        <AdminTable
          label="Stores setting up"
          empty="Every active store has finished onboarding."
          columns={[
            { label: 'Store', width: 'minmax(0,2fr)' },
            { label: 'Waits for', width: 'minmax(0,1.5fr)' },
            { label: 'Klaviyo', width: 'minmax(0,1fr)' },
            { label: 'Created', width: 'minmax(0,1fr)' },
            { label: 'Last activity', width: 'minmax(0,1fr)' },
            { label: '', width: '110px' }
          ]}
          rows={rows.map((s) => ({
            key: s.id,
            cells: [
              <Two
                key="s"
                main={
                  <Link
                    href={`/admin/clients/${s.id}` as Route}
                    className="hover:underline"
                  >
                    {s.name}
                  </Link>
                }
                sub={
                  s.owner ??
                  (s.ownerInvite ? `${s.ownerInvite} (invited)` : 'No owner')
                }
              />,
              nextForStore(s),
              klaviyoWords(s.klaviyo),
              day(s.createdAt),
              day(s.lastActivity),
              <ButtonLink
                key="o"
                href={`/admin/clients/${s.id}` as Route}
                label="Open"
                kind="outline"
                size="row"
              />
            ]
          }))}
        />
      </div>
    </Card>
  )
}
