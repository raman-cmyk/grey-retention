import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { Card } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import { SelectField } from '@/features/admin/fields'
import { cancelAdminInvite, changeAdmin, inviteAdmin } from './actions'
import type { AdminTeam } from './data'
import { AdminTable, ClosedForm, NotOpened, Two, day } from './ui'
import { adminRoleHelp, adminRoleLabel } from './words'

const roleOptions = (['admin', 'super_admin'] as const).map((r) => ({
  value: r,
  label: `${adminRoleLabel[r]}: ${adminRoleHelp[r]}`
}))

/** Admin team (ADM-CONSOLE item 1): who runs GROS, invites and roles. */
export function TeamScreen({ team }: { team: AdminTeam | null }) {
  if (!team) return <NotOpened what="The admin team" href="/admin/team" />
  const { super: isSuper, me } = team
  return (
    <>
      <Card label="Admins">
        <div className="flex flex-col gap-[var(--space-6)]">
          <div className="flex flex-wrap items-start justify-between gap-[var(--space-4)]">
            <div className="flex flex-col gap-[var(--space-1)]">
              <h2 className="type-heading">Admins</h2>
              <p className="type-body text-[var(--stone)]">
                {team.admins.filter((a) => a.active).length} active.{' '}
                {isSuper
                  ? 'Only super admins change the team.'
                  : 'Only a super admin can change the team.'}
              </p>
            </div>
            {isSuper ? (
              <ClosedForm label="Invite an admin" kind="main">
                <ActionButton action={inviteAdmin} label="Send invite">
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
                    defaultValue="admin"
                    options={roleOptions}
                  />
                </ActionButton>
              </ClosedForm>
            ) : null}
          </div>
          <ActionAnswers>
            <AdminTable
              label="Admins"
              empty="No admins yet."
              columns={[
                { label: 'Person', width: 'minmax(0,2fr)' },
                { label: 'Role' },
                { label: 'State' },
                { label: 'Last sign-in' },
                { label: '', width: 'minmax(0,2fr)' }
              ]}
              rows={team.admins.map((a) => ({
                key: a.profileId,
                cells: [
                  <Two
                    key="p"
                    main={a.name || a.email || 'No name'}
                    sub={a.name ? a.email : null}
                  />,
                  adminRoleLabel[a.role],
                  a.active ? 'Active' : 'Switched off',
                  day(a.lastSignIn),
                  isSuper && a.profileId !== me ? (
                    <div
                      key="a"
                      className="flex flex-wrap gap-[var(--space-2)]"
                    >
                      {a.active ? (
                        <ActionButton
                          action={changeAdmin}
                          label={
                            a.role === 'admin'
                              ? 'Make super admin'
                              : 'Make admin'
                          }
                          spokenLabel={a.email ?? a.name}
                          kind="outline"
                          size="row"
                          fields={{
                            profile: a.profileId,
                            role: a.role === 'admin' ? 'super_admin' : 'admin',
                            active: 'true'
                          }}
                        />
                      ) : null}
                      <ActionButton
                        action={changeAdmin}
                        label={a.active ? 'Switch off' : 'Switch on'}
                        spokenLabel={a.email ?? a.name}
                        kind="quiet"
                        size="row"
                        confirm={
                          a.active
                            ? `Switch ${a.email ?? 'this admin'} off? They can no longer open admin. Their account stays.`
                            : undefined
                        }
                        fields={{
                          profile: a.profileId,
                          role: a.role,
                          active: a.active ? 'false' : 'true'
                        }}
                      />
                    </div>
                  ) : a.profileId === me ? (
                    <span key="a" className="type-caption text-[var(--stone)]">
                      You
                    </span>
                  ) : null
                ]
              }))}
            />
          </ActionAnswers>
        </div>
      </Card>
      {team.invites.length ? (
        <Card label="Open invites">
          <div className="flex flex-col gap-[var(--space-6)]">
            <div className="flex flex-col gap-[var(--space-1)]">
              <h2 className="type-heading">Open invites</h2>
              <p className="type-body text-[var(--stone)]">
                Email sending is not switched on. Tell each person yourself:
                they create an account with this email, then sign in at
                /admin/login.
              </p>
            </div>
            <ActionAnswers>
              <AdminTable
                label="Open admin invites"
                empty="No open invites."
                columns={[
                  { label: 'Email', width: 'minmax(0,2fr)' },
                  { label: 'Role' },
                  { label: 'Ends' },
                  { label: '' }
                ]}
                rows={team.invites.map((i) => ({
                  key: i.id,
                  cells: [
                    i.email,
                    adminRoleLabel[i.role],
                    i.expired ? 'Expired' : day(i.expiresAt),
                    isSuper ? (
                      <ActionButton
                        key="c"
                        action={cancelAdminInvite}
                        label="Cancel"
                        spokenLabel={i.email}
                        kind="quiet"
                        size="row"
                        fields={{ id: i.id }}
                      />
                    ) : null
                  ]
                }))}
              />
            </ActionAnswers>
          </div>
        </Card>
      ) : null}
    </>
  )
}
