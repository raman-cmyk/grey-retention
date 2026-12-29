import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { buttonClasses } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { cn } from '@/lib/utils'
import { undoFlowChange } from './actions'
import type { BuiltEmail, BuiltFlow } from './built'
import { ChangeForm, ChangeLog, FreshOnReturn } from './change-form'
import type { FlowChange } from './changes'
import { messageClaudeUrl } from './message-link'

const ideas = ['Shorter words', 'Bigger photo', 'Another subject'] as const
const textIdeas = [
  'Make it shorter',
  'Make it friendlier',
  'Say it another way'
] as const

const bubble =
  'type-body max-w-[340px] rounded-[var(--radius-md)] px-4 py-3 break-words'

/**
 * FLOW-107: talk to GROS about the open email. The owner's own Claude makes
 * each change, so GROS never answers as if it was done before it is.
 */
export function ChangePanel({
  flow,
  email,
  changes,
  owner,
  save,
  gone,
  request
}: {
  flow: string
  email: BuiltEmail
  /** Every change of the flow; null: they could not be read. */
  changes: FlowChange[] | null
  owner: boolean
  save: BuiltFlow['save']
  /** Klaviyo no longer has the flow GROS saved. */
  gone: boolean
  /** A fresh key for this page's Ask click. */
  request: string
}) {
  const isText = email.channel === 'text'
  const mine = (changes ?? []).filter((c) => c.job === email.job)
  const working = email.state === 'designing'
  const open = mine.some((c) => c.state === 'open')
  // The same rule as the database: a saved flow is not changed here.
  const inKlaviyo = !!save && (save.held || save.state === 'saved')
  const stop = !owner
    ? 'The workspace owner asks for changes.'
    : inKlaviyo
      ? gone
        ? 'This flow is gone from Klaviyo, so it cannot be changed here. Remove it and build it again.'
        : save.state === 'saved'
          ? 'This flow is in Klaviyo. GROS cannot change it from here yet: change it in Klaviyo.'
          : 'This flow is being saved in Klaviyo. Finish that first.'
      : working
        ? `Claude is working on this ${isText ? 'text' : 'email'}. You can ask again when it is saved.`
        : null
  return (
    <Card size="small">
      <div className="flex flex-col items-stretch gap-[var(--space-4)]">
        <h2 className="type-heading">What do you want to change?</h2>
        <ActionAnswers>
          <ChangeLog count={mine.length}>
            <li className={cn(bubble, 'self-start bg-[var(--mist)]')}>
              {isText
                ? 'The words of this text. When it is sent stays the same.'
                : 'Words, photos and look of this email. When it is sent stays the same.'}
            </li>
            {changes ? null : (
              <li className={cn(bubble, 'self-start bg-[var(--mist)]')}>
                Your earlier changes could not be read just now.
              </li>
            )}
            {mine.map((change) => (
              <li key={change.id} className="flex flex-col gap-[6px]">
                <p className={cn(bubble, 'self-end bg-[var(--lime-soft)]')}>
                  {change.words}
                </p>
                <div className="flex flex-wrap items-center gap-x-3">
                  <p className="type-caption text-[var(--stone)]">
                    {change.state === 'done'
                      ? isText
                        ? 'New words saved'
                        : 'New design saved'
                      : change.state === 'undone'
                        ? 'Taken back'
                        : working
                          ? 'Your Claude is on it'
                          : 'Waiting for your Claude'}
                  </p>
                  {change.undo && owner && !inKlaviyo && !working ? (
                    <ActionButton
                      action={undoFlowChange}
                      label="Undo"
                      spokenLabel={change.words}
                      kind="quiet"
                      fields={{ flow, change: change.id }}
                    />
                  ) : null}
                </div>
              </li>
            ))}
          </ChangeLog>
          <FreshOnReturn />
          {owner && open && !working && !inKlaviyo ? (
            <a
              href={messageClaudeUrl(email)}
              target="_blank"
              rel="noreferrer"
              className={cn(buttonClasses('outline', 'row'), 'self-start')}
            >
              Make the change in Claude
            </a>
          ) : null}
          {stop ? (
            <p className="type-caption text-[var(--stone)]">{stop}</p>
          ) : (
            <ChangeForm
              key={email.position}
              ideas={mine.length ? [] : isText ? textIdeas : ideas}
              example={
                isText ? 'Make it sound like us' : 'Make the photo bigger'
              }
              fields={{ request, flow, email: String(email.position) }}
            />
          )}
        </ActionAnswers>
      </div>
    </Card>
  )
}
