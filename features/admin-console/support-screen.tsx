import { ActionButton } from '@/components/gros/action'
import { Card } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import { SelectField } from '@/features/admin/fields'
import { endSupport, startSupport } from './actions'
import type { SupportVisits } from './data'
import { AdminTable, ClosedForm, Two, moment } from './ui'

/**
 * ADM-SUPPORT (owner pick 5): open the store as GROS support. The visit
 * acts as Staff, is shown to the store's owner and managers, ends by
 * itself and is in the admin log. The last 20 visits are listed.
 */
export function SupportCard({
  store,
  active,
  visits
}: {
  store: string
  active: boolean
  visits: SupportVisits | null
}) {
  const mine = visits?.find((v) => v.mine && v.open)
  return (
    <Card label="Support visits">
      <div className="flex flex-col gap-[var(--space-6)]">
        <div className="flex flex-wrap items-start justify-between gap-[var(--space-4)]">
          <div className="flex flex-col gap-[var(--space-1)]">
            <h2 className="type-heading">See the store as its team does</h2>
            <p className="type-body text-[var(--stone)]">
              You open GROS inside this store as Staff, for the time you choose.
              Its owner and managers see that you are there and why, and can end
              it.
            </p>
          </div>
          {mine ? (
            <ActionButton
              action={endSupport}
              label="End my visit"
              fields={{ store }}
            />
          ) : active ? (
            <ClosedForm label="Open as support" kind="main">
              <ActionButton
                action={startSupport}
                label="Open the store"
                fields={{ store }}
              >
                <SelectField
                  label="For"
                  name="hours"
                  defaultValue="1"
                  options={[
                    { value: '1', label: '1 hour' },
                    { value: '4', label: '4 hours' },
                    { value: '24', label: '24 hours' }
                  ]}
                />
                <Field
                  label="Why (the store sees this)"
                  name="reason"
                  required
                  minLength={3}
                  maxLength={300}
                />
              </ActionButton>
            </ClosedForm>
          ) : (
            <p className="type-body text-[var(--stone)]">
              The store is paused. Reopen it to visit.
            </p>
          )}
        </div>
        {visits === null ? (
          <p className="type-body text-[var(--stone)]">
            Past visits could not be read. Reload the page.
          </p>
        ) : (
          <AdminTable
            label="Support visits"
            empty="No support visits yet."
            columns={[
              { label: 'Who', width: 'minmax(0,1.5fr)' },
              { label: 'Why', width: 'minmax(0,3fr)' },
              { label: 'When', width: 'minmax(0,2fr)' }
            ]}
            rows={visits.map((v) => ({
              key: v.id,
              cells: [
                v.admin ?? 'An admin',
                v.reason,
                <Two
                  key="w"
                  main={
                    v.open
                      ? `Open until ${moment(v.endsAt)}`
                      : v.endedAt
                        ? `Ended ${moment(v.endedAt)}`
                        : `Ran out ${moment(v.endsAt)}`
                  }
                  sub={`Started ${moment(v.startsAt)}`}
                />
              ]
            }))}
          />
        )}
      </div>
    </Card>
  )
}
