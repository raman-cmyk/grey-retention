import type { Route } from 'next'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { SelectField } from '@/features/admin/fields'
import { addMember, setUserStatus } from './actions'
import type { AuditRow, StoreRow, UserRow } from './data'
import {
  AdminTable,
  ClosedForm,
  FilterLinks,
  NotOpened,
  SearchRow,
  Two,
  day,
  moment
} from './ui'
import { adminRoleLabel, auditWords, storeRoleLabel } from './words'

/** Who needs a look: people who signed up and never got in come first. */
export const userFilters = [
  { key: 'all', label: 'Everyone', fits: () => true },
  {
    key: 'never',
    label: 'Never signed in',
    fits: (u: UserRow) => !u.lastSignIn
  },
  {
    key: 'no-store',
    label: 'No store',
    fits: (u: UserRow) => !u.stores.length && !u.admin
  },
  {
    key: 'off',
    label: 'Switched off',
    fits: (u: UserRow) => u.status === 'inactive'
  }
] as const
export type UserFilter = (typeof userFilters)[number]['key']

/** Users (ADM-CONSOLE item 3): anyone, their stores, add to a store. */
export function UsersScreen({
  users,
  stores,
  search,
  show = 'all',
  isSuper,
  me
}: {
  users: UserRow[] | null
  stores: StoreRow[] | null
  search: string
  show?: UserFilter
  isSuper: boolean
  me: string
}) {
  if (!users) return <NotOpened what="Users" href="/admin/users" />
  const filter = userFilters.find((f) => f.key === show) ?? userFilters[0]
  const at = (key: UserFilter) => {
    const params = new URLSearchParams({
      ...(search ? { q: search } : {}),
      ...(key === 'all' ? {} : { show: key })
    }).toString()
    return `/admin/users${params ? `?${params}` : ''}`
  }
  const storeOptions = (stores ?? []).map((s) => ({
    value: s.id,
    label: s.name
  }))
  return (
    <Card label="Users">
      <div className="flex flex-col gap-[var(--space-6)]">
        <div className="flex flex-wrap items-start justify-between gap-[var(--space-4)]">
          <SearchRow
            action="/admin/users"
            label="Find a person by email or name"
            placeholder="Email or name"
            value={search}
            kept={{ show: show === 'all' ? '' : show }}
          />
          {storeOptions.length ? (
            <ClosedForm label="Add someone to a store" kind="main">
              <ActionButton action={addMember} label="Add">
                <Field
                  label="Email"
                  name="email"
                  type="email"
                  required
                  autoComplete="off"
                />
                <SelectField
                  label="Store"
                  name="store"
                  options={storeOptions}
                />
                <SelectField
                  label="Role"
                  name="role"
                  defaultValue="staff"
                  options={(['owner', 'admin', 'staff'] as const).map((r) => ({
                    value: r,
                    label: storeRoleLabel[r]
                  }))}
                />
              </ActionButton>
            </ClosedForm>
          ) : null}
        </div>
        <FilterLinks
          label="Which people"
          items={userFilters.map((f) => ({
            label: `${f.label} ${users.filter(f.fits).length}`,
            href: at(f.key),
            here: f.key === show
          }))}
        />
        {users.length === 200 ? (
          <p className="type-caption text-[var(--stone)]">
            These are the 200 newest. Search to find anyone else.
          </p>
        ) : null}
        <ActionAnswers>
          <AdminTable
            label="Users"
            empty={
              users.length
                ? 'Nobody here.'
                : 'Nobody matches. Try part of the email.'
            }
            columns={[
              { label: 'Person', width: 'minmax(0,2fr)' },
              { label: 'Stores', width: 'minmax(0,2fr)' },
              { label: 'Account', width: 'minmax(0,2fr)' },
              { label: 'Last sign-in', width: 'minmax(0,1fr)' },
              { label: '', width: '110px' }
            ]}
            rows={users.filter(filter.fits).map((u) => ({
              key: u.id,
              cells: [
                <Two
                  key="p"
                  main={u.name || u.email || 'No name'}
                  sub={[
                    u.name ? u.email : null,
                    u.admin ? adminRoleLabel[u.admin] : null
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                />,
                u.stores.length ? (
                  <ul key="s" className="flex flex-col">
                    {u.stores.map((s) => (
                      <li key={s.membershipId}>
                        <Link
                          href={`/admin/clients/${s.storeId}` as Route}
                          className="underline underline-offset-4"
                        >
                          {s.store}
                        </Link>{' '}
                        <span className="text-[var(--stone)]">
                          {storeRoleLabel[s.role]}
                          {s.status === 'active'
                            ? ''
                            : s.status === 'inactive'
                              ? ', switched off'
                              : ', invited'}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <span key="s" className="text-[var(--stone)]">
                    No store
                  </span>
                ),
                <Two
                  key="a"
                  main={u.status === 'active' ? 'Active' : 'Switched off'}
                  sub={`${u.verified ? 'Email confirmed' : 'Email not confirmed'} · joined ${day(u.createdAt)}`}
                />,
                day(u.lastSignIn),
                isSuper && u.id !== me ? (
                  <ActionButton
                    key="x"
                    action={setUserStatus}
                    label={u.status === 'active' ? 'Switch off' : 'Switch on'}
                    spokenLabel={u.email ?? u.name}
                    kind="quiet"
                    size="row"
                    confirm={
                      u.status === 'active'
                        ? `Switch off ${u.email ?? 'this account'}? They cannot open GROS or admin until you switch it back on.`
                        : undefined
                    }
                    fields={{
                      person: u.id,
                      status: u.status === 'active' ? 'inactive' : 'active'
                    }}
                  />
                ) : null
              ]
            }))}
          />
        </ActionAnswers>
      </div>
    </Card>
  )
}

/** Admin log (ADM-CONSOLE item 4): every admin action, newest first. */
export function LogScreen({
  rows,
  store,
  storeName
}: {
  rows: AuditRow[] | null
  store?: string
  storeName?: string | null
}) {
  if (!rows) return <NotOpened what="The admin log" href="/admin/log" />
  const last = rows.at(-1)
  return (
    <Card label="Admin log">
      <div className="flex flex-col gap-[var(--space-6)]">
        <div className="flex flex-wrap items-center justify-between gap-[var(--space-4)]">
          <div className="flex flex-col gap-[var(--space-1)]">
            <h2 className="type-heading">
              {store
                ? `Admin actions on ${storeName ?? 'this store'}`
                : 'Every admin action'}
            </h2>
            <p className="type-body text-[var(--stone)]">
              Who did what, newest first. Times are UTC. Actions from before 7
              Dec 2026 are not in the log.
            </p>
          </div>
          {store ? (
            <ButtonLink
              href="/admin/log"
              label="All stores"
              kind="outline"
              size="row"
            />
          ) : null}
        </div>
        <AdminTable
          label="Admin log"
          empty="No admin actions yet."
          columns={[
            { label: 'When', width: 'minmax(0,1.2fr)' },
            { label: 'Who', width: 'minmax(0,1.5fr)' },
            { label: 'What', width: 'minmax(0,3fr)' },
            { label: 'Store', width: 'minmax(0,1.2fr)' }
          ]}
          rows={rows.map((r) => ({
            key: String(r.id),
            cells: [
              moment(r.at),
              r.actor ?? 'Unknown',
              auditWords(r.action, r.target, r.detail),
              r.storeId ? (
                <Link
                  key="s"
                  href={`/admin/clients/${r.storeId}` as Route}
                  className="underline underline-offset-4"
                >
                  {r.store ?? 'Store'}
                </Link>
              ) : (
                <span key="s" className="text-[var(--stone)]">
                  Platform
                </span>
              )
            ]
          }))}
        />
        {rows.length === 100 && last ? (
          <ButtonLink
            href={
              `/admin/log?${new URLSearchParams({
                ...(store ? { store } : {}),
                before: String(last.id)
              })}` as Route
            }
            label="Older"
            kind="outline"
            size="row"
          />
        ) : null}
      </div>
    </Card>
  )
}
