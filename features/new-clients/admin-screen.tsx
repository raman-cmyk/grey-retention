import type { Route } from 'next'
import { ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { ErrorState } from '@/components/gros/states'
import {
  AdminTable,
  ClosedForm,
  moment,
  Two
} from '@/features/admin-console/ui'
import type { StoreRow } from '@/features/admin-console/data'
import { StoresSettingUp } from '@/features/admin-console/store-setup'
import { answerWebsiteMessage, uploadSkill } from './actions'
import type { WebsiteMessages } from './store'

const timeWords: Record<string, string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening'
}

/**
 * ONB-CLIENT-001: the stores still setting up, who wrote to GROS on the website, and the design skill
 * new clients download for their own Claude.
 */
export function NewClientsScreen({
  stores,
  inbox,
  skillSince,
  isSuper
}: {
  stores: StoreRow[] | null
  inbox: WebsiteMessages | null
  skillSince: string | null
  isSuper: boolean
}) {
  return (
    <>
      <StoresSettingUp stores={stores} />
      <Card label="Messages from the website">
        <div className="flex flex-col gap-[var(--space-6)]">
          <h2 className="type-heading">Messages from the website</h2>
          {inbox ? (
            <AdminTable
              label="Messages from the website"
              empty="Nobody has written yet. Contact and Book a demo messages come here."
              columns={[
                { label: 'Who', width: 'minmax(0,2fr)' },
                { label: 'What', width: 'minmax(0,2.5fr)' },
                { label: 'When', width: 'minmax(0,1.4fr)' },
                { label: 'Answer', width: '280px' }
              ]}
              rows={inbox.messages.map((m) => ({
                key: m.id,
                cells: [
                  <Two
                    key="who"
                    main={m.name}
                    sub={[m.email, m.website].filter(Boolean).join(' · ')}
                  />,
                  <Two
                    key="what"
                    main={m.kind === 'demo' ? 'Wants a demo' : 'Message'}
                    sub={
                      <span className="whitespace-pre-line">
                        {[
                          m.bestTime
                            ? [timeWords[m.bestTime] ?? m.bestTime, m.timeZone]
                                .filter(Boolean)
                                .join(', ')
                            : null,
                          m.message
                        ]
                          .filter(Boolean)
                          .join('\n')}
                      </span>
                    }
                  />,
                  moment(m.createdAt),
                  <div
                    key="answer"
                    className="flex flex-wrap items-center gap-[var(--space-3)]"
                  >
                    {m.doneAt ? null : (
                      <a
                        href={`mailto:${m.email}`}
                        className="type-body-strong text-[var(--forest)] underline"
                      >
                        Write back
                      </a>
                    )}
                    <ActionButton
                      action={answerWebsiteMessage}
                      label={m.doneAt ? 'Open again' : 'Mark answered'}
                      kind="outline"
                      fields={{ message: m.id, answered: m.doneAt ? '0' : '1' }}
                    />
                  </div>
                ]
              }))}
            />
          ) : (
            <ErrorState
              title="The messages did not open"
              reason="Reload to try again."
              action={
                <ButtonLink
                  href={'/admin/new-clients' as Route}
                  label="Reload"
                />
              }
            />
          )}
        </div>
      </Card>
      <Card label="Design skill">
        <div className="flex flex-col gap-[var(--space-4)]">
          <h2 className="type-heading">Design skill for their Claude</h2>
          <p className="type-body text-[var(--stone)]">
            {skillSince
              ? `New clients download it while they connect Claude. Uploaded ${moment(skillSince)}.`
              : 'New clients need this skill before their Claude can design campaign emails. Upload its zip once, and every store owner can download it.'}
          </p>
          {isSuper ? (
            <ClosedForm
              label={skillSince ? 'Replace it' : 'Upload the skill'}
              kind={skillSince ? 'outline' : 'main'}
            >
              <ActionButton action={uploadSkill} label="Save the skill">
                <label className="flex flex-col gap-[var(--space-2)]">
                  <span className="type-body-strong">The zip of the skill</span>
                  <input
                    type="file"
                    name="skill"
                    accept=".zip,application/zip"
                    required
                    className="type-body"
                  />
                </label>
              </ActionButton>
            </ClosedForm>
          ) : (
            <p className="type-body text-[var(--stone)]">
              Only a super admin can upload it.
            </p>
          )}
        </div>
      </Card>
    </>
  )
}
