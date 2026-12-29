import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { buttonClasses } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { cn } from '@/lib/utils'
import { undoFlowChange } from './actions'
import type { BuiltEmail, BuiltFlow } from './built'
import { ChangeForm, ChangeLog, FreshOnReturn } from './change-form'
import type { FlowChange } from './changes'
import { goesOut, lasting, laterTime, messageName, seenOf } from './times'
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
 * each change, so GROS never answers as if it was done before it is. When a
 * message goes out, or that it goes out at all, GROS changes at once
 * (FLOW-118); that is about the flow, so it shows beside every message.
 */
export function ChangePanel({
  flow,
  email,
  changes,
  owner,
  gone,
  request
}: {
  flow: Pick<BuiltFlow, 'id' | 'kind' | 'emails' | 'save'>
  email: BuiltEmail
  /** Every change of the flow; null: they could not be read. */
  changes: FlowChange[] | null
  owner: boolean
  /** Klaviyo no longer has the flow GROS saved. */
  gone: boolean
  /** A fresh key for this page's Ask click. */
  request: string
}) {
  const { save } = flow
  const isText = email.channel === 'text'
  const mine = (changes ?? []).filter((c) => c.time || c.job === email.job)
  const working = email.state === 'designing'
  const open = mine.some((c) => c.state === 'open')
  const it = isText ? 'text' : 'email'
  const later = laterTime(flow.kind, flow.emails, email.position)
  /** The flow stays a flow without it: another email is left. */
  const spare = flow.emails.some(
    (e) => e.position !== email.position && (e.channel ?? 'email') === 'email'
  )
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
                ? 'The words of this text, or when it goes out.'
                : 'Words, photos and look of this email, or when it goes out.'}
              {later && !stop
                ? ` For example: “Send ${messageName(email, flow.emails).toLowerCase()} after ${lasting(later)}”.`
                : null}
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
                    {change.time && change.state === 'done'
                      ? change.time.to === null
                        ? `${change.time.message} is out of this flow`
                        : `${change.time.message} goes out ${goesOut(change.time.to)}. Before: ${goesOut(change.time.from)}`
                      : change.state === 'done'
                        ? isText
                          ? 'New words saved'
                          : 'New design saved'
                        : change.state === 'undone'
                          ? 'Taken back'
                          : working
                            ? 'Your Claude is on it'
                            : 'Waiting for your Claude'}
                  </p>
                  {change.undo &&
                  owner &&
                  !inKlaviyo &&
                  (!working || (!!change.time && change.job !== email.job)) ? (
                    <ActionButton
                      action={undoFlowChange}
                      label="Undo"
                      spokenLabel={change.words}
                      kind="quiet"
                      fields={{ flow: flow.id, change: change.id }}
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
              ideas={
                mine.some((c) => c.job === email.job)
                  ? []
                  : [
                      ...(isText ? textIdeas : ideas),
                      ...(later ? [`Send it after ${lasting(later)}`] : []),
                      ...(isText || spare ? [`Remove this ${it}`] : [])
                    ]
              }
              example={
                isText ? 'Make it sound like us' : 'Make the photo bigger'
              }
              fields={{
                request,
                flow: flow.id,
                email: String(email.position),
                seen: seenOf(flow.emails)
              }}
            />
          )}
        </ActionAnswers>
      </div>
    </Card>
  )
}
