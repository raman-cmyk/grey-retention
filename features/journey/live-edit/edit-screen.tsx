import type { Route } from 'next'
import { Suspense, type ReactNode } from 'react'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { buttonClasses, ButtonLink } from '@/components/gros/button'
import { Mark } from '@/components/gros/mark'
import { cn } from '@/lib/utils'
import { originalPreviewHtml } from '@/features/inbox/original-preview-html'
import type { KlaviyoClient } from '@/lib/providers/klaviyo/client'
import type {
  FlowDefinition,
  NamedMetric
} from '@/lib/providers/klaviyo/flow-definitions'
import { fromGros, fromOwner } from '../bubbles'
import { EmailFrame } from '../email-frame'
import { startWords } from '../flow-screen'
import { FlowSteps, offWord, titleOf } from '../flow-steps'
import styles from '../journey.module.css'
import { channelNames, flowHref, FlowStatus } from '../parts'
import {
  choicesParam,
  openMessage,
  sequence,
  type Choices,
  type Message
} from '../sequence'
import { atWords } from '../words'
import { leaveOut, pushLive, putOldBack, undoLiveAsk } from './actions'
import {
  asksOf,
  emailEditsOf,
  goingOut,
  isStale,
  placesOf,
  toPush,
  withChanges,
  type LiveChange
} from './draft'
import { editEmail } from './email-edit'
import { EmailStage, LiveFlowChat, PartOfEmail } from './email-stage'
import { pushNotes } from './notes'
import { PhoneSend } from './phone-send'
import { rawEmail, type LiveDraft, type LivePush, type Pushes } from './store'

const ideas = [
  'What would you improve?',
  'Another subject',
  'Send the last one a day later'
] as const

export function liveEditHref(
  flowId: string,
  choices: Choices = {},
  message: string | null = null,
  check = false
) {
  const q = new URLSearchParams()
  if (Object.keys(choices).length) q.set('path', choicesParam(choices))
  if (message) q.set('message', message)
  if (check) q.set('check', '1')
  const query = q.toString()
  return `/journey/${flowId}/edit${query ? `?${query}` : ''}` as Route
}

type Shared = {
  sample: boolean
  flow: FlowDefinition
  client: KlaviyoClient
  choices: Choices
  asked: unknown
  draft: LiveDraft
  /** Where a test email goes: the address the owner signs in with. */
  inbox: string
}
const many = (n: number) => `${n} change${n === 1 ? '' : 's'}`
/** A change with its place, where the words alone do not say it. */
const fullLabel = (c: LiveChange) =>
  c.what.kind === 'wait' ? c.label : `${c.place}: ${c.label}`

function Bar({
  flow,
  sample,
  note,
  children
}: {
  flow: FlowDefinition
  sample: boolean
  note: string | null
  children: ReactNode
}) {
  return (
    <section
      aria-label="Flow"
      className={cn(
        'flex flex-wrap items-center justify-between gap-[var(--space-3)] rounded-[var(--radius-lg)] px-[var(--space-7)] py-[var(--space-3)]',
        flow.status === 'live' ? 'bg-[var(--lime-soft)]' : 'bg-[var(--white)]'
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-[var(--space-3)]">
        <h1 className="type-page-title min-w-0 truncate" title={flow.name}>
          {flow.name}
        </h1>
        <FlowStatus status={flow.status} />
        {note ? <p className="type-label shrink-0">{note}</p> : null}
        {sample ? (
          <p className="type-caption shrink-0 text-[var(--stone)]">
            Sample data, not your store
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 flex-wrap gap-[var(--space-2)]">
        {children}
      </div>
    </section>
  )
}

/** Change a flow that is in Klaviyo by talking to GROS. */
export function LiveEditScreen({
  flow,
  sample,
  metrics,
  client,
  choices,
  asked,
  draft,
  inbox,
  pushes,
  when
}: Shared & {
  metrics: NamedMetric[]
  pushes: Pushes
  /** When that push ended, in the store's time. */
  when: string | null
}) {
  const push = pushes.last
  const next = withChanges(flow, draft.changes)
  const rows = sequence(next, choices)
  const open = openMessage(rows, asked)
  const names = new Map(metrics.map((m) => [m.id, m.name]))
  const was = placesOf(flow)
  const will = placesOf(next)
  const now = toPush(flow, draft.changes)
  const live = flow.status === 'live'
  const changed = (m: Message) => {
    const before = flow.actions.get(m.id)
    if (before?.kind !== 'message') return null
    if (before.status !== m.status)
      return m.status === 'live' ? 'Turned on' : 'Turned off'
    const from = was.get(m.id)
    const to = will.get(m.id)
    if (from && to && from.minutes !== to.minutes)
      return `Was ${atWords(from.minutes / 60)}`
    return now.some((c) => c.step === m.id) ? 'Changed' : null
  }
  const at = rows.find((r) => r.kind === 'message' && r.message === open)
  return (
    <>
      <Bar
        flow={flow}
        sample={sample}
        note={
          now.length
            ? 'Your changes are not live yet'
            : when && push?.kind === 'push' && push.state === 'done'
              ? `Pushed ${when}`
              : null
        }
      >
        <ButtonLink
          href={flowHref(flow.id)}
          label="Close"
          kind="outline"
          size="row"
        />
        {draft.changes.length ? (
          <ButtonLink
            href={liveEditHref(flow.id, {}, null, true)}
            label={now.length ? `Review ${many(now.length)}` : 'Review'}
            size="row"
          />
        ) : (
          <a
            href={`https://www.klaviyo.com/flow/${flow.id}/edit`}
            target="_blank"
            rel="noreferrer"
            className={buttonClasses('outline', 'row')}
          >
            Open in Klaviyo
          </a>
        )}
      </Bar>
      <PartOfEmail key={open?.id}>
        <div className={styles.workspace}>
          <section
            aria-label="Steps"
            className={cn(styles.pane, styles.stepsPane)}
          >
            <h2 className="type-page-title px-3">
              {startWords(flow, metrics)}
            </h2>
            <FlowSteps
              flow={next}
              rows={rows}
              open={open}
              choices={choices}
              metricName={(id) => names.get(id) ?? null}
              href={(way, message) => liveEditHref(flow.id, way, message)}
              changed={changed}
            />
          </section>
          <section aria-label="Message" className={styles.pane}>
            {open ? (
              <Suspense
                key={open.id}
                fallback={
                  <p role="status" className="type-body p-[var(--space-5)]">
                    Opening the message
                  </p>
                }
              >
                <OpenOne
                  at={at?.kind === 'message' ? at.at : ''}
                  flow={flow}
                  client={client}
                  message={open}
                  draft={draft}
                  inbox={inbox}
                />
              </Suspense>
            ) : (
              <p className="type-body p-[var(--space-5)] text-[var(--stone)]">
                This path sends no messages
              </p>
            )}
          </section>
          <section aria-label="Talk to GROS" className={styles.pane}>
            <header className={styles.chatHead}>
              <Mark size={36} decorative />
              <div className="min-w-0">
                <h2 className="type-heading">Talk to GROS</h2>
                <p className="type-caption text-[var(--stone)]">
                  About this flow
                </p>
              </div>
            </header>
            <ActionAnswers>
              <LiveFlowChat
                intro={
                  <Intro
                    flow={flow}
                    pushes={pushes}
                    draft={draft}
                    live={live}
                  />
                }
                items={asksOf(draft.changes).map((ask) => ({
                  id: ask.id,
                  node: (
                    <>
                      <p className={fromOwner}>{ask.words}</p>
                      <div className={cn(fromGros, 'w-[88%]')}>
                        <ul className="flex flex-col gap-2">
                          {ask.changes.map((c) => (
                            <li
                              key={c.id}
                              className="type-label rounded-[var(--radius-sm)] bg-[var(--white)] px-3 py-2 font-semibold break-words"
                            >
                              {fullLabel(c)}
                            </li>
                          ))}
                        </ul>
                        <div className="-mb-2 -ml-3">
                          <ActionButton
                            action={undoLiveAsk}
                            label="Undo"
                            spokenLabel={ask.words}
                            kind="quiet"
                            fields={{ flow: flow.id, ask: ask.id }}
                          />
                        </div>
                      </div>
                    </>
                  )
                }))}
                foot={null}
                stop={
                  push?.state === 'pushing'
                    ? 'This flow is being pushed to Klaviyo. Reload the page in a minute.'
                    : null
                }
                ideas={draft.changes.length ? [] : ideas}
                fields={{
                  flow: flow.id,
                  email: 'live',
                  message: open?.id ?? ''
                }}
              />
            </ActionAnswers>
          </section>
        </div>
      </PartOfEmail>
    </>
  )
}

/** The first thing GROS says: how the last push went, or how this works. */
function Intro({
  flow,
  pushes: { last: push, back },
  draft,
  live
}: {
  flow: FlowDefinition
  pushes: Pushes
  draft: LiveDraft
  live: boolean
}) {
  const start = live
    ? 'Ask me anything about this flow, or tell me what to change. It keeps sending as it is until you push your changes.'
    : 'Ask me anything about this flow, or tell me what to change. Nothing changes in Klaviyo until you push your changes.'
  if (!push || push.state === 'pushing' || push.state === 'refused')
    return start
  const done = push.items.filter((i) => i.state === 'done')
  const rest = push.items.filter((i) => i.state !== 'done')
  const list = (items: LivePush['items']) => (
    <ul className="mt-2 flex flex-col gap-2">
      {items.map((i) => (
        <li
          key={i.step}
          className="type-label rounded-[var(--radius-sm)] bg-[var(--white)] px-3 py-2 break-words"
        >
          {i.place === 'Flow' ? null : (
            <span className="block text-[var(--stone)]">{i.place}</span>
          )}
          {i.labels.map((l, n) => (
            <span key={n} className="block font-semibold">
              {l}
            </span>
          ))}
        </li>
      ))}
    </ul>
  )
  const other = done.filter((i) => i.other)
  return (
    <>
      {push.state === 'done' ? (
        <>
          <p>
            {push.kind === 'restore'
              ? 'The old version is back in Klaviyo. I read the flow again to be sure.'
              : `Your changes are ${live ? 'live' : 'saved'} in Klaviyo. I read the flow again to be sure.`}
          </p>
          {push.kind === 'push' ? list(done) : null}
        </>
      ) : (
        <>
          <p>
            {done.length
              ? 'Only a part is in Klaviyo. This is there:'
              : 'I could not see that the last push worked.'}
          </p>
          {done.length ? list(done) : null}
          {push.note ? <p className="mt-3">{push.note}</p> : null}
          {rest.length ? (
            <>
              <p className="mt-3">
                I am not sure of this, or it is not there yet:
              </p>
              {list(rest)}
              <p className="mt-3">
                {draft.changes.length
                  ? 'Those changes are still here, so you can push again.'
                  : 'Open the flow in Klaviyo to look.'}
              </p>
            </>
          ) : null}
        </>
      )}
      {other.length ? (
        <p className="mt-3">
          Klaviyo also shows something else changed in{' '}
          {other.map((i) => `the ${i.place}`).join(', ')}. Open the flow in
          Klaviyo to look.
        </p>
      ) : null}
      {back ? (
        <div className="-mb-2 -ml-3">
          <ActionButton
            action={putOldBack}
            label="Put the old version back"
            kind="quiet"
            fields={{
              flow: flow.id,
              push: back.push.id,
              seen: String(draft.version)
            }}
            confirm={`Put this back in Klaviyo as it was before your push? ${[...new Set(back.items.map((i) => (i.place === 'Flow' ? 'the waits' : `the ${i.place}`)))].join(', ')}.${back.items.some((i) => i.ended) ? ' The test that ended does not start again.' : ''}`}
          />
        </div>
      ) : null}
    </>
  )
}

/** What the draft makes of an email's design; null when it does not fit. */
function made(html: string, changes: LiveChange[], id: string) {
  const edits = emailEditsOf(changes, id)
  try {
    return edits.length ? editEmail(html, edits) : null
  } catch {
    return null
  }
}

const Missing = ({ children }: { children: ReactNode }) => (
  <p className={cn(styles.sayings, 'type-body text-[var(--stone)]')}>
    {children}
  </p>
)

async function OpenOne({
  at,
  flow,
  client,
  message,
  draft,
  inbox
}: {
  at: string
  flow: FlowDefinition
  client: KlaviyoClient
  message: Message
  draft: LiveDraft
  inbox: string
}) {
  const head = (can: boolean) => (
    <>
      <h2 className="type-page-title">
        {at}, {channelNames[message.channel].toLowerCase()}
      </h2>
      {message.channel === 'email' ? (
        <p className="type-body-strong break-words">
          {message.subject ?? 'No subject yet'}
        </p>
      ) : null}
      {message.preview ? (
        <p className="type-caption break-words text-[var(--stone)]">
          {message.preview}
        </p>
      ) : null}
      {message.testing ? (
        <p className="type-caption text-[var(--stone)]">
          Klaviyo is testing versions of this. This is the main one
        </p>
      ) : null}
      {can ? (
        <p className="type-caption text-[var(--stone)]">
          Click a part of the email to talk about only that part
        </p>
      ) : null}
    </>
  )
  const stage = (inside: ReactNode) => (
    <>
      <div className={styles.messageHead}>
        <div className="min-w-0">{head(false)}</div>
      </div>
      <div className={styles.stageFill}>{inside}</div>
    </>
  )
  if (message.channel !== 'email')
    return stage(
      message.channel === 'text' && message.body ? (
        <div className="flex justify-center p-[var(--space-5)]">
          <p className={cn(styles.text, 'type-body')}>{message.body}</p>
        </div>
      ) : (
        <Missing>Open Klaviyo to see this message</Missing>
      )
    )
  const raw = await rawEmail(client, message)
  if ('missing' in raw)
    return raw.html
      ? stage(
          <EmailFrame
            title={message.subject ?? 'Email'}
            html={originalPreviewHtml(raw.html)}
          />
        )
      : stage(<Missing>{raw.missing}</Missing>)
  const next = made(raw.html, goingOut(flow, draft.changes), message.id)
  return (
    <EmailStage
      title={message.subject ?? 'Email'}
      head={head(true)}
      live={originalPreviewHtml(raw.html)}
      next={next === null ? null : originalPreviewHtml(next)}
      phone={{
        fields: {
          flow: flow.id,
          message: message.id,
          seen: String(draft.version)
        },
        inbox
      }}
    />
  )
}

/** Every change, old next to new, and the one button that makes it live. */
export async function LiveCheckScreen({
  flow,
  sample,
  client,
  asked,
  draft,
  inbox,
  stop
}: Omit<Shared, 'choices'> & {
  /** Why nothing can be pushed now; null: it can. */
  stop: string | null
}) {
  const now = toPush(flow, draft.changes)
  const next = withChanges(flow, draft.changes)
  const places = placesOf(flow)
  // Changes that would do nothing (asked for and taken back in words) stay out.
  const shown = draft.changes.filter(
    (c) => now.includes(c) || c.out || isStale(flow, c)
  )
  const inMessage = (c: LiveChange) =>
    c.what.kind !== 'wait' && c.what.kind !== 'status'
  const groups = [...new Set(shown.filter(inMessage).map((c) => c.step))].map(
    (id) => ({
      id,
      name:
        places.get(id)?.name ||
        shown.find((c) => c.step === id)?.place ||
        'Email',
      changes: shown.filter((c) => c.step === id && inMessage(c))
    })
  )
  const steps = shown.filter((c) => !inMessage(c))
  const viewable = groups.filter(
    (g) => flow.actions.get(g.id)?.kind === 'message'
  )
  const picked =
    asked === 'flow' && steps.length
      ? null
      : (viewable.find((g) => g.id === asked) ?? viewable[0] ?? null)
  const message = picked ? (flow.actions.get(picked.id) as Message) : null
  const touched = [
    ...new Set(now.filter((c) => c.what.kind === 'email').map((c) => c.step))
  ]
  const raws = await Promise.all(
    [...new Set([...(message ? [message.id] : []), ...touched])].map(
      async (id) => {
        const m = flow.actions.get(id) as Message
        return [
          id,
          m.channel === 'email' ? await rawEmail(client, m) : null
        ] as const
      }
    )
  )
  const raw = message ? raws.find(([id]) => id === message.id)?.[1] : null
  const notes = pushNotes(
    flow,
    now,
    raws.some(
      ([id, r]) =>
        touched.includes(id) && r && !('missing' in r) && r.dragAndDrop
    )
  )
  const row = (c: LiveChange) => {
    const stale = isStale(flow, c)
    const label = c.what.kind === 'status' ? fullLabel(c) : c.label
    return (
      <li key={c.id} className={styles.changeRow}>
        <div className="min-w-0">
          <p
            className={cn(
              'type-body break-words',
              (c.out || stale) && 'text-[var(--stone)]'
            )}
          >
            {label}
          </p>
          {stale ? (
            <p className="type-caption text-[var(--signal-ink)]">
              This changed in Klaviyo since you asked, so it stays out. Ask for
              it again
            </p>
          ) : c.out ? (
            <p className="type-caption text-[var(--stone)]">Left out</p>
          ) : null}
        </div>
        <ActionButton
          action={leaveOut}
          label={stale ? 'Remove' : c.out ? 'Take in' : 'Leave out'}
          spokenLabel={label}
          kind="quiet"
          fields={{
            flow: flow.id,
            change: c.id,
            want: stale ? 'remove' : c.out ? 'in' : 'out'
          }}
        />
      </li>
    )
  }
  const heading = (name: string, to: string, current: boolean) => (
    <h3 className="type-label mt-[var(--space-4)] text-[var(--stone)]">
      {groups.length + (steps.length ? 1 : 0) > 1 ? (
        <a
          href={`${liveEditHref(flow.id, {}, to, true)}`}
          aria-current={current ? 'true' : undefined}
          className={cn(
            'inline-flex min-h-9 items-center underline underline-offset-4',
            current && 'font-semibold text-[var(--forest)] no-underline'
          )}
        >
          {name}
        </a>
      ) : (
        name
      )}
    </h3>
  )
  const side = (label: string, body: ReactNode) => (
    <div className={styles.side} role="group" aria-label={label}>
      <p className="type-label text-center font-semibold">{label}</p>
      <div className={styles.sideBody}>{body}</div>
    </div>
  )
  const after = message ? (next.actions.get(message.id) as Message) : null
  const lines = (m: Message) => (
    <div className="border-b border-[var(--line)] px-4 py-3">
      <p className="type-label font-semibold break-words">
        {m.subject ?? 'No subject yet'}
      </p>
      {m.preview ? (
        <p className="type-caption break-words text-[var(--stone)]">
          {m.preview}
        </p>
      ) : null}
    </div>
  )
  const body = (m: Message, isNew: boolean) => {
    if (m.channel !== 'email')
      return <p className="type-body p-4 whitespace-pre-wrap">{m.body}</p>
    const html =
      raw && 'html' in raw && raw.html
        ? ((isNew
            ? made(raw.html, goingOut(flow, draft.changes), m.id)
            : null) ?? raw.html)
        : null
    return (
      <div className="flex min-h-0 flex-col">
        {lines(m)}
        {html ? (
          <EmailFrame
            title={isNew ? 'New email' : 'Email that is live now'}
            html={originalPreviewHtml(html)}
          />
        ) : (
          <Missing>
            {raw && 'missing' in raw ? raw.missing : 'No design'}
          </Missing>
        )}
      </div>
    )
  }
  const order = (it: FlowDefinition) => {
    const when = placesOf(it)
    return (
      <ol className="flex flex-col p-4">
        {[...it.actions.values()]
          .filter((a): a is Message => a.kind === 'message' && when.has(a.id))
          .sort((a, b) => when.get(a.id)!.minutes - when.get(b.id)!.minutes)
          .map((m) => (
            <li key={m.id} className="py-2">
              <p className="type-label flex justify-between gap-2 font-semibold">
                {when.get(m.id)!.name}
                {offWord(it, m) ? <span>{offWord(it, m)}</span> : null}
              </p>
              <p className="type-caption truncate text-[var(--stone)]">
                {titleOf(m)}
              </p>
            </li>
          ))}
      </ol>
    )
  }
  const live = flow.status === 'live'
  return (
    <>
      <Bar
        flow={flow}
        sample={sample}
        note={now.length ? 'Your changes are not live yet' : null}
      >
        <ButtonLink
          href={liveEditHref(flow.id, {}, message?.id ?? null)}
          label="Back to editing"
          kind="outline"
          size="row"
        />
      </Bar>
      <div className={styles.review}>
        <section aria-label="Old and new" className={styles.pane}>
          <div className={styles.messageHead}>
            <h2 className="type-page-title">
              {picked ? picked.name : 'The flow'}
            </h2>
            {message && raw && !('missing' in raw) ? (
              <PhoneSend
                key={message.id}
                fields={{
                  flow: flow.id,
                  message: message.id,
                  seen: String(draft.version)
                }}
                version="new"
                note="This is the new version."
                inbox={inbox}
              />
            ) : null}
          </div>
          <div className={styles.pair}>
            {message && after ? (
              <>
                {side(
                  live ? 'Live now' : 'In Klaviyo now',
                  body(message, false)
                )}
                {side('New', body(after, true))}
              </>
            ) : (
              <>
                {side(live ? 'Live now' : 'In Klaviyo now', order(flow))}
                {side('New', order(next))}
              </>
            )}
          </div>
        </section>
        <section aria-label="Check your changes" className={styles.pane}>
          <ActionAnswers>
            <div className="min-h-0 flex-1 overflow-y-auto px-[var(--space-5)] pt-[var(--space-5)] pb-[var(--space-3)]">
              <h2 className="type-page-title">Check your changes</h2>
              {shown.length ? null : (
                <p className="type-body mt-[var(--space-3)] text-[var(--stone)]">
                  Nothing to push yet
                </p>
              )}
              {groups.map((g) => (
                <div key={g.id}>
                  {heading(g.name, g.id, picked?.id === g.id)}
                  <ul className="flex flex-col gap-1">{g.changes.map(row)}</ul>
                </div>
              ))}
              {steps.length ? (
                <div>
                  {heading('Flow', 'flow', !picked)}
                  <ul className="flex flex-col gap-1">{steps.map(row)}</ul>
                </div>
              ) : null}
              {notes.length ? (
                <div className={styles.notes}>
                  {notes.map((n) => (
                    <div key={n.title}>
                      <p className="type-label font-semibold">{n.title}</p>
                      <p className="type-caption text-[var(--stone)]">
                        {n.words}
                      </p>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </ActionAnswers>
          <div className={styles.pushFoot}>
            {stop ? (
              <p className="type-label">{stop}</p>
            ) : now.length ? (
              <ActionButton
                action={pushLive}
                label={live ? 'Push to live' : 'Save in Klaviyo'}
                fields={{
                  flow: flow.id,
                  seen: String(draft.version),
                  changes: now.map((c) => c.id).join(',')
                }}
              />
            ) : (
              <p className="type-label">Nothing to push yet</p>
            )}
          </div>
        </section>
      </div>
    </>
  )
}
