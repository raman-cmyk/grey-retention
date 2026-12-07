import { Mail, MailX } from 'lucide-react'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import { ListRow, RowList } from '@/components/gros/list-row'
import { formatBrandDate } from '@/lib/brand-time'
import { markEmailExample, removeEmailExample } from './actions'
import {
  maxWriterExamples,
  type ExamplesView,
  type ShownExample
} from './examples'

/**
 * BDI-002: Example emails on the Brand page. The owner picks an email his
 * store sent (the stored Klaviyo history), says whether he likes it or
 * never wants one like it again, and why. The writers follow the liked
 * ones' tone and approach and avoid what the "never" reasons object to.
 * The owner or an admin edits (as the command); staff read the same list
 * without the form or Remove. An example the writers no longer read says
 * why (`exampleUses`).
 */

const controlClass =
  'type-body w-full rounded-[var(--radius-md)] border-2 border-transparent bg-[var(--mist)] px-[var(--space-4)] text-[var(--ink)] focus:border-[var(--forest)] focus:bg-[var(--white)] focus:outline-none min-h-[var(--control-lg)]'

function Thumb({ never }: { never: boolean }) {
  return (
    <span
      aria-hidden
      className="gros-thumb flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--mist)] text-[var(--stone)]"
    >
      {never ? <MailX size={18} /> : <Mail size={18} />}
    </span>
  )
}

function Select({
  id,
  label,
  name,
  children
}: {
  id: string
  label: string
  name: string
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-[var(--space-2)]">
      <label htmlFor={id} className="gros-field-label text-[var(--ink)]">
        {label}
      </label>
      <select id={id} name={name} className={controlClass}>
        {children}
      </select>
    </div>
  )
}

/** Why the writers do not read an example, or nothing when they do. */
function unused(e: ShownExample, assistant: string) {
  switch (e.use) {
    case 'gone':
      return 'Not used: no longer in your Klaviyo history'
    case 'over':
      return `Not used: ${assistant} uses your ${maxWriterExamples} newest of each kind`
    case 'noReason':
      return 'Not used: say why you never want it again'
    default:
      return ''
  }
}

export function ExamplesCard({
  view,
  editor,
  assistant,
  timezone
}: {
  view: ExamplesView | null
  /** The owner or an admin: the form and Remove. */
  editor: boolean
  assistant: string
  timezone: string
}) {
  const title = 'Example emails'
  return (
    <Card label={title}>
      <div className="flex flex-col gap-[var(--space-5)]">
        <ActionAnswers>
          <div className="flex flex-col gap-[var(--space-2)]">
            <h2
              id="examples"
              className="type-heading scroll-mt-[var(--space-6)]"
            >
              {title}
            </h2>
            <p className="type-body text-[var(--stone)]">
              {`Mark emails you sent that you like, or never want again, and say why. ${assistant} writes in the style of the ones you like and avoids what you said no to. It uses your ${maxWriterExamples} newest of each kind.`}
            </p>
          </div>
          {!view ? (
            <p className="type-body text-[var(--stone)]">
              We could not read your example emails just now. Open this page
              again in a minute.
            </p>
          ) : (
            <>
              {view.examples.length === 0 ? (
                <p className="type-body text-[var(--stone)]">
                  No examples yet.
                </p>
              ) : (
                <RowList label={title}>
                  {view.examples.map((e) => (
                    <ListRow
                      key={e.id}
                      wrap
                      thumbnail={<Thumb never={e.verdict === 'never'} />}
                      title={e.subject ?? 'No subject'}
                      details={[
                        e.verdict === 'like' ? 'You like it' : 'Never again',
                        e.reason,
                        unused(e, assistant),
                        e.sentAt
                          ? `Sent ${formatBrandDate(e.sentAt, timezone) ?? ''}`.trim()
                          : ''
                      ]}
                      end={
                        editor ? (
                          <ActionButton
                            action={removeEmailExample}
                            label="Remove"
                            spokenLabel={`Remove: ${e.subject ?? 'No subject'}`}
                            kind="outline"
                            size="row"
                            fields={{ id: e.id }}
                          />
                        ) : null
                      }
                    />
                  ))}
                </RowList>
              )}
              {editor && view.choices.length ? (
                <ActionButton
                  action={markEmailExample}
                  label="Save example"
                  kind="outline"
                >
                  <div className="grid gap-[var(--space-4)] sm:grid-cols-2">
                    <Select id="example-message" label="Email" name="message">
                      {view.choices.map((c) => (
                        <option key={c.id} value={c.id}>
                          {[c.subject, formatBrandDate(c.sentAt, timezone)]
                            .filter(Boolean)
                            .join(', sent ')}
                        </option>
                      ))}
                    </Select>
                    <Select
                      id="example-verdict"
                      label="What you think"
                      name="verdict"
                    >
                      <option value="like">I like it</option>
                      <option value="never">Never again</option>
                    </Select>
                  </div>
                  <Field
                    label="Why (needed for Never again)"
                    name="reason"
                    maxLength={500}
                    autoComplete="off"
                  />
                </ActionButton>
              ) : editor ? (
                <div className="flex flex-col items-start gap-[var(--space-3)]">
                  <p className="type-body text-[var(--stone)]">
                    {`No sent emails to pick from yet. They appear here after ${assistant} reads your Klaviyo history.`}
                  </p>
                  <ButtonLink
                    href="/settings#klaviyo"
                    label="Open Klaviyo settings"
                    kind="outline"
                  />
                </div>
              ) : null}
            </>
          )}
        </ActionAnswers>
      </div>
    </Card>
  )
}
