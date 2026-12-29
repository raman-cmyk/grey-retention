import type { Route } from 'next'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink, buttonClasses } from '@/components/gros/button'
import { Mark } from '@/components/gros/mark'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { cn } from '@/lib/utils'
import { undoFlowChange } from './actions'
import type { BuiltEmail, BuiltFlow } from './built'
import type { FlowChange } from './changes'
import { FlowChat } from './flow-chat'
import { fromGros, fromOwner } from './bubbles'
import { FreshOnReturn } from './fresh-on-return'
import styles from './journey.module.css'
import {
  goesOut,
  lasting,
  laterTime,
  messageName,
  roomFor,
  seenOf
} from './times'
import { builtHref, messageClaudeUrl } from './message-link'

const ideas = ['Shorter words', 'Bigger photo', 'Another subject'] as const
const textIdeas = [
  'Make it shorter',
  'Make it friendlier',
  'Say it another way'
] as const

/** What GROS did itself, about when a message goes out. */
const doneWords = ({ message, from, to }: NonNullable<FlowChange['time']>) =>
  to === null
    ? `Done. ${message} is out of this flow.`
    : from === null
      ? `Done. ${message} is new in this flow. It goes out ${goesOut(to)}, and your Claude makes it.`
      : `Done. ${message} goes out ${goesOut(to)}. Before: ${goesOut(from)}.`

/**
 * FLOW-107: talk to GROS about the open email. The owner's own Claude makes
 * each change, so GROS never answers as if it was done before it is. When a
 * message goes out, or that it goes out at all, GROS changes at once
 * (FLOW-118), and so does one more message (FLOW-121); that is about the
 * flow, so it shows beside every message.
 */
export function ChangePanel({
  flow,
  email,
  changes,
  owner,
  gone,
  archived = false,
  request
}: {
  flow: Pick<BuiltFlow, 'id' | 'kind' | 'emails' | 'save'>
  email: BuiltEmail
  /** Every change of the flow; null: they could not be read. */
  changes: FlowChange[] | null
  owner: boolean
  /** Klaviyo no longer has the flow GROS saved. */
  gone: boolean
  /** The store archived it in Klaviyo: it takes no changes there. */
  archived?: boolean
  /** A fresh key for this page's Ask click. */
  request: string
}) {
  const { save } = flow
  const isText = email.channel === 'text'
  const mine = (changes ?? []).filter((c) => c.time || c.job === email.job)
  const working = email.state === 'designing'
  /** Nothing to talk about yet. A draft that shows can always be discussed. */
  const unseen = working && !(isText ? email.text : email.html)
  const open = mine.some((c) => c.state === 'open')
  const it = isText ? 'text' : 'email'
  const later = laterTime(flow.kind, flow.emails, email.position)
  const room = roomFor(flow.kind, flow.emails, 'email')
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
        : archived
          ? 'This flow is archived in Klaviyo. Restore it there first, then you can edit it.'
          : save.state === 'saved'
            ? 'Press Edit this flow and tell me what you want. This page keeps showing it as it was saved.'
            : save.state === 'saving'
              ? 'This flow is being saved in Klaviyo. Finish that first.'
              : 'Saving this flow in Klaviyo stopped halfway. Finish that first.'
      : unseen
        ? `Claude is working on this ${it}. We can talk about it here when there is something to see.`
        : null
  const waiting = owner && open && !working && !inKlaviyo
  /** Where the owner changes a flow that is in Klaviyo (FLOW-EDIT-001). */
  const edit =
    owner && !gone && !archived && save?.state === 'saved' && save.klaviyoFlow
      ? (`/journey/${save.klaviyoFlow}/edit` as Route)
      : null
  return (
    <section
      aria-label="Talk to GROS"
      className={cn(
        styles.pane,
        '[&>p:not(:empty)]:px-5 [&>p:not(:empty)]:pb-4'
      )}
    >
      <header className={styles.chatHead}>
        <Mark size={36} decorative />
        <div className="min-w-0">
          <h2 className="type-heading">Talk to GROS</h2>
          <p className="type-caption text-[var(--stone)]">
            About {messageName(email, flow.emails).toLowerCase()}
          </p>
        </div>
      </header>
      <ActionAnswers>
        <FlowChat
          // Another message is another conversation.
          key={email.position}
          intro={
            // Never "tell me what to change" where nothing can be asked.
            inKlaviyo && changes
              ? gone || archived || save.state !== 'saved'
                ? 'There is nothing to change here now.'
                : 'This flow is in Klaviyo now. It is changed on its own edit page.'
              : working && !inKlaviyo
                ? `Claude is still working on this ${it}. Ask me anything about what you see. You can ask for changes once it is saved.`
                : changes
                  ? `What do you think of this ${it}? Ask me anything about it, or tell me what to change.`
                  : 'Your earlier changes could not be read just now.'
          }
          items={mine.map((change) => {
            const undo =
              change.undo &&
              owner &&
              !inKlaviyo &&
              (!working || (!!change.time && change.job !== email.job))
            /** The message this added, when it is not the open one. */
            const added =
              change.time?.from === null && change.state === 'done'
                ? flow.emails.find(
                    (e) => e.job === change.job && e.job !== email.job
                  )
                : undefined
            return {
              id: change.id,
              node: (
                <>
                  <p className={fromOwner}>{change.words}</p>
                  <div className={fromGros}>
                    <p>
                      {change.time && change.state === 'done'
                        ? doneWords(change.time)
                        : change.state === 'done'
                          ? `Done. The new ${isText ? 'words are' : 'design is'} saved.`
                          : change.state === 'undone'
                            ? 'Taken back.'
                            : working
                              ? 'Your Claude is on it.'
                              : email.state === 'look'
                                ? `Claude saved a new version, but this ${it} is not finished yet. Continue in Claude to finish it.`
                                : 'Got it. Your Claude makes this change.'}
                    </p>
                    {added || undo ? (
                      <div className="-mb-2 -ml-3 flex flex-wrap">
                        {added ? (
                          <Link
                            href={builtHref(flow.id, added.position)}
                            scroll={false}
                            className={buttonClasses('quiet')}
                          >
                            Open {messageName(added, flow.emails).toLowerCase()}
                          </Link>
                        ) : null}
                        {undo ? (
                          <ActionButton
                            action={undoFlowChange}
                            label="Undo"
                            spokenLabel={change.words}
                            kind="quiet"
                            fields={{ flow: flow.id, change: change.id }}
                          />
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </>
              )
            }
          })}
          foot={
            waiting ? (
              <a
                href={messageClaudeUrl(email)}
                target="_blank"
                rel="noreferrer"
                className={cn(buttonClasses('lime', 'row'), 'mt-3')}
              >
                {email.state === 'look'
                  ? 'Continue in Claude'
                  : 'Make the change in Claude'}
              </a>
            ) : edit ? (
              <p className="mt-3">
                <ButtonLink href={edit} label="Edit this flow" size="row" />
              </p>
            ) : null
          }
          stop={stop}
          ideas={
            working || mine.some((c) => c.job === email.job)
              ? []
              : [
                  ...(isText ? textIdeas : ideas),
                  ...(later ? [`Send it after ${lasting(later)}`] : []),
                  ...(room ? [`Add an email after ${lasting(room)}`] : []),
                  ...(isText || spare ? [`Remove this ${it}`] : [])
                ]
          }
          fields={{
            request,
            flow: flow.id,
            email: String(email.position),
            seen: seenOf(flow.emails)
          }}
        />
      </ActionAnswers>
      <FreshOnReturn />
    </section>
  )
}
