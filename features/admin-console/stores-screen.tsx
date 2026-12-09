import type { Route } from 'next'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import { SelectField } from '@/features/admin/fields'
import {
  addMember,
  changeInvite,
  changeMember,
  createStore,
  updateStore
} from './actions'
import type { AdminStore, Plans, StoreRow, SupportVisits } from './data'
import { StorePlanCard } from './plans-screen'
import { SupportCard } from './support-screen'
import { AdminTable, ClosedForm, NotOpened, Two, day, moment } from './ui'
import { storeRoleLabel } from './words'
import type { StoreControls } from './store-controls-data'
import type { KlaviyoHealth } from './data'
import {
  StoreNavigation,
  StoreOverview,
  StoreLimits,
  StoreConnectionHealth,
  StoreJobs,
  StoreNotes,
  type StoreSection
} from './store-controls-screen'
import { StoreUtilities } from './store-utilities'
import styles from './store-controls.module.css'

const storeHref = (id: string) => `/admin/clients/${id}` as Route
const klaviyoWords = (k: 'active' | 'revoked' | null) =>
  k === 'active'
    ? 'Key saved'
    : k === 'revoked'
      ? 'Key removed'
      : 'Not connected'
const onboardingWords: Record<string, string> = {
  pending: 'Setup not started',
  in_progress: 'Setting up',
  complete: 'Set up'
}
const roleOptions = (['owner', 'admin', 'staff'] as const).map((r) => ({
  value: r,
  label: storeRoleLabel[r]
}))

/** Stores (ADM-CONSOLE item 2): every store, and Create a store. */
export function StoresScreen({
  stores,
  isSuper = true
}: {
  stores: StoreRow[] | null
  /** Only a super admin creates a store (it gives someone owner access). */
  isSuper?: boolean
}) {
  if (!stores) return <NotOpened what="Stores" href="/admin/clients" />
  const active = stores.filter((s) => s.status === 'active').length
  return (
    <Card label="Stores">
      <div className="flex flex-col gap-[var(--space-6)]">
        <div className="flex flex-wrap items-start justify-between gap-[var(--space-4)]">
          <div className="flex flex-col gap-[var(--space-1)]">
            <h2 className="type-heading">
              {stores.length} {stores.length === 1 ? 'store' : 'stores'}
            </h2>
            <p className="type-body text-[var(--stone)]">
              {active} active, {stores.length - active} paused
            </p>
          </div>
          {isSuper ? (
            <ClosedForm label="Create a store" kind="main">
              <ActionButton action={createStore} label="Create store">
                <Field
                  label="Store name"
                  name="name"
                  required
                  maxLength={120}
                />
                <Field
                  label="Store address (letters, numbers and hyphens)"
                  name="slug"
                  required
                  maxLength={60}
                  pattern="[a-z0-9]+(-[a-z0-9]+)*"
                />
                <Field
                  label="Time zone"
                  name="timezone"
                  defaultValue="UTC"
                  required
                />
                <Field
                  label="Owner's email"
                  name="owner"
                  type="email"
                  required
                  autoComplete="off"
                />
              </ActionButton>
              <p className="type-caption text-[var(--stone)]">
                If the owner already has a GROS account they are added at once.
                Otherwise they are invited; email sending is not switched on, so
                tell them to sign up with this email.
              </p>
            </ClosedForm>
          ) : null}
        </div>
        <AdminTable
          label="Stores"
          empty="No stores yet."
          columns={[
            { label: 'Store', width: 'minmax(0,2fr)' },
            { label: 'Owner', width: 'minmax(0,2fr)' },
            { label: 'People' },
            { label: 'Klaviyo' },
            { label: 'State' },
            { label: 'Last activity' },
            { label: '' }
          ]}
          rows={stores.map((s) => ({
            key: s.id,
            cells: [
              <Two
                key="n"
                main={s.name}
                sub={onboardingWords[s.onboarding] ?? s.onboarding}
              />,
              s.owner ??
                (s.ownerInvite ? `${s.ownerInvite} (invited)` : 'No owner'),
              `${s.members}${s.invites ? ` + ${s.invites} invited` : ''}`,
              klaviyoWords(s.klaviyo),
              s.status === 'active' ? 'Active' : 'Paused',
              day(s.lastActivity),
              <ButtonLink
                key="o"
                href={storeHref(s.id)}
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

function Facts({ items }: { items: [string, string][] }) {
  return (
    <dl className={styles.facts}>
      {items.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="type-body text-[var(--stone)]">{k}</dt>
          <dd className="type-body-strong break-words">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

/** One store (ADM-CONSOLE item 2): its facts, people, invites, activity. */
export function StoreScreen({
  store,
  created = false,
  visits = [],
  plans = null,
  controls = null,
  health = null,
  section = 'overview',
  canOpen = false,
  isSuper = false
}: {
  store: AdminStore | null
  created?: boolean
  visits?: SupportVisits | null
  /** ADM-PLANS: the plans read, for this store's plan and billing. */
  plans?: Plans | null
  controls?: StoreControls | null
  health?: KlaviyoHealth[number] | null
  section?: StoreSection
  canOpen?: boolean
  isSuper?: boolean
}) {
  if (!store) return <NotOpened what="This store" href="/admin/clients" />
  const s = store
  return (
    <>
      <Card label="Store">
        <div className="flex flex-col gap-[var(--space-6)]">
          <div className="flex flex-wrap items-start justify-between gap-[var(--space-4)]">
            <div className="flex flex-col gap-[var(--space-1)]">
              <h2 className="type-heading">{s.name}</h2>
              {created ? (
                <p role="status" className="type-body text-[var(--forest)]">
                  Store created.
                </p>
              ) : null}
            </div>
            <ClosedForm label="Change store">
              <ActionButton
                action={updateStore}
                label="Save store"
                fields={{ store: s.id }}
              >
                <Field
                  label="Store name"
                  name="name"
                  defaultValue={s.name}
                  required
                  maxLength={120}
                />
                <Field
                  label="Time zone"
                  name="timezone"
                  defaultValue={s.timezone}
                  required
                />
                <SelectField
                  label="State"
                  name="status"
                  defaultValue={s.status}
                  options={[
                    { value: 'active', label: 'Active' },
                    {
                      value: 'paused',
                      label: 'Paused: its people cannot open it'
                    }
                  ]}
                />
              </ActionButton>
            </ClosedForm>
          </div>
          <Facts
            items={[
              ['State', s.status === 'active' ? 'Active' : 'Paused'],
              ['Setup', onboardingWords[s.onboarding] ?? s.onboarding],
              ['Address', s.slug],
              ['Time zone', s.timezone],
              ['Created', day(s.createdAt)],
              [
                'Klaviyo',
                s.klaviyo
                  ? `${klaviyoWords(s.klaviyo.status)}, checked ${day(s.klaviyo.checkedAt)}${
                      s.klaviyo.missingScopes.length
                        ? `. Missing access: ${s.klaviyo.missingScopes.join(', ')}`
                        : ''
                    }`
                  : 'Not connected'
              ]
            ]}
          />
          <StoreUtilities storeId={s.id} diagnostics={controls} />
        </div>
      </Card>
      <StoreNavigation storeId={s.id} section={section} />
      {section === 'overview' ? (
        <StoreOverview controls={controls} storeId={s.id} canOpen={canOpen} />
      ) : null}
      {section === 'billing' ? (
        <>
          <StoreLimits controls={controls} isSuper={isSuper} />
          <StorePlanCard
            plans={plans}
            storeId={s.id}
            showUsage={!controls?.cycle}
          />
        </>
      ) : null}
      {section === 'connections' ? (
        <StoreConnectionHealth
          health={health}
          storeId={s.id}
          canOpen={canOpen}
        />
      ) : null}
      {section === 'people' ? (
        <>
          <SupportCard
            store={s.id}
            active={s.status === 'active'}
            visits={visits}
          />
          <Card label="People">
            <div className="flex flex-col gap-[var(--space-6)]">
              <div className="flex flex-wrap items-start justify-between gap-[var(--space-4)]">
                <h2 className="type-heading">People</h2>
                <ClosedForm label="Add a person" kind="main">
                  <ActionButton
                    action={addMember}
                    label="Add"
                    fields={{ store: s.id }}
                  >
                    <Field
                      label="Email"
                      name="email"
                      type="email"
                      required
                      autoComplete="off"
                    />
                    <SelectField
                      label="Role"
                      name="role"
                      defaultValue="staff"
                      options={roleOptions}
                    />
                  </ActionButton>
                </ClosedForm>
              </div>
              <ActionAnswers>
                <AdminTable
                  label="People"
                  empty="Nobody is on this store yet."
                  columns={[
                    { label: 'Person', width: 'minmax(0,2fr)' },
                    { label: 'Role' },
                    { label: 'State' },
                    { label: 'Last sign-in' },
                    { label: '', width: 'minmax(0,2fr)' }
                  ]}
                  rows={s.members.map((m) => ({
                    key: m.id,
                    cells: [
                      <Two
                        key="p"
                        main={m.name || m.email || 'No name'}
                        sub={m.name ? m.email : null}
                      />,
                      storeRoleLabel[m.role],
                      !m.accountActive
                        ? 'Account off'
                        : m.status === 'active'
                          ? 'Active'
                          : m.status === 'inactive'
                            ? 'Switched off'
                            : 'Invited',
                      day(m.lastSignIn),
                      <div
                        key="a"
                        className="flex flex-col gap-[var(--space-2)]"
                      >
                        <ClosedForm label="Change">
                          <ActionButton
                            action={changeMember}
                            label="Save"
                            spokenLabel={m.email ?? m.name}
                            fields={{ membership: m.id, store: s.id }}
                          >
                            <SelectField
                              label="Role"
                              name="role"
                              defaultValue={m.role}
                              options={roleOptions}
                            />
                            <SelectField
                              label="State"
                              name="status"
                              defaultValue={
                                m.status === 'inactive' ? 'inactive' : 'active'
                              }
                              options={[
                                { value: 'active', label: 'Active' },
                                {
                                  value: 'inactive',
                                  label: 'Switched off this store'
                                }
                              ]}
                            />
                          </ActionButton>
                        </ClosedForm>
                      </div>
                    ]
                  }))}
                />
              </ActionAnswers>
            </div>
          </Card>
          {s.invites.length ? (
            <Card label="Open invites">
              <div className="flex flex-col gap-[var(--space-6)]">
                <div className="flex flex-col gap-[var(--space-1)]">
                  <h2 className="type-heading">Open invites</h2>
                  <p className="type-body text-[var(--stone)]">
                    No email is sent yet. The person signs up with this email
                    and accepts the invite.
                  </p>
                </div>
                <ActionAnswers>
                  <AdminTable
                    label="Open invites"
                    empty="No open invites."
                    columns={[
                      { label: 'Email', width: 'minmax(0,2fr)' },
                      { label: 'Role' },
                      { label: 'Ends' },
                      { label: '', width: 'minmax(0,2fr)' }
                    ]}
                    rows={s.invites.map((i) => ({
                      key: i.id,
                      cells: [
                        i.email,
                        storeRoleLabel[i.role],
                        i.expired ? 'Expired' : day(i.expiresAt),
                        <div
                          key="a"
                          className="flex flex-wrap gap-[var(--space-2)]"
                        >
                          <ActionButton
                            action={changeInvite}
                            label="Renew"
                            spokenLabel={i.email}
                            kind="outline"
                            size="row"
                            fields={{
                              invite: i.id,
                              renew: 'true',
                              store: s.id
                            }}
                          />
                          <ActionButton
                            action={changeInvite}
                            label="Cancel"
                            spokenLabel={i.email}
                            kind="quiet"
                            size="row"
                            fields={{
                              invite: i.id,
                              renew: 'false',
                              store: s.id
                            }}
                          />
                        </div>
                      ]
                    }))}
                  />
                </ActionAnswers>
              </div>
            </Card>
          ) : null}
        </>
      ) : null}
      {section === 'activity' ? (
        <>
          <StoreNotes controls={controls} />
          <StoreJobs controls={controls} />
          <ButtonLink
            href={`/admin/log?store=${s.id}` as Route}
            label="Admin log"
            kind="quiet"
            size="row"
          />
          <Card label="Recent activity">
            <div className="flex flex-col gap-[var(--space-6)]">
              <h2 className="type-heading">Recent activity in the store</h2>
              <AdminTable
                label="Recent activity"
                empty="Nothing has happened in this store yet."
                columns={[
                  { label: 'When', width: 'minmax(0,1fr)' },
                  { label: 'What', width: 'minmax(0,2fr)' },
                  { label: 'Who', width: 'minmax(0,2fr)' }
                ]}
                rows={s.events.map((e, i) => ({
                  key: `${e.at}-${i}`,
                  cells: [
                    moment(e.at),
                    e.kind.replaceAll('_', ' '),
                    e.actor ?? 'GROS'
                  ]
                }))}
              />
            </div>
          </Card>
        </>
      ) : null}
    </>
  )
}
