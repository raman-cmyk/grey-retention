import type { Route } from 'next'
import { ActionButton } from '@/components/gros/action'
import { buttonClasses, ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { flowClaudeUrl } from '@/features/client-design/skill'
import { SelectField } from '@/features/admin/fields'
import { cn } from '@/lib/utils'
import {
  deleteBuiltFlow,
  removeGoneFlow,
  saveBuiltFlow,
  turnBuiltFlow
} from './actions'
import {
  builtChannels,
  builtPreview,
  type BuiltEmail,
  type BuiltFlow,
  type EmailState
} from './built'
import { cartMarker } from './cart-block'
import { ChangePanel } from './change-panel'
import type { FlowChange } from './changes'
import styles from './journey.module.css'
import { messageClaudeUrl } from './message-link'
import { ChannelIcon, FlowStatus, journeyHref, messageWords } from './parts'
import { emailAt, recipes, sendsWhen } from './recipes'
import type { StartLists } from './start-lists'
import type { FlowNow } from './sending'
import { goneWords } from './words'

export const builtHref = (
  id: string,
  email?: number,
  version?: 'plain'
): Route => {
  const q = new URLSearchParams()
  if (email) q.set('email', String(email))
  if (version) q.set('version', version)
  const query = q.toString()
  return `/journey/built/${id}${query ? `?${query}` : ''}` as Route
}

const stateWords: Record<EmailState, string> = {
  waiting: 'Waiting for your Claude',
  designing: 'Claude is designing this',
  stopped: 'Claude stopped',
  look: 'Needs your look',
  ready: 'Ready'
}

/** The same in the narrow list beside the time. */
const shortState: Record<EmailState, string> = {
  waiting: 'Waiting',
  designing: 'Designing',
  stopped: 'Stopped',
  look: 'Needs your look',
  ready: 'Ready'
}

/** Its messages in words: "2 emails", or "2 emails, 1 text" (FLOW-115). */
const counted = (flow: BuiltFlow) => messageWords(builtChannels(flow))
const kinds = (flow: BuiltFlow) => (flow.texts ? 'emails and texts' : 'emails')

/**
 * Where the whole flow stands, for its row on the journey. `inKlaviyo` is
 * the saved flow as Klaviyo shows it now: its status there, null when a
 * complete read no longer finds it, undefined when GROS cannot tell.
 */
export function builtLine(
  flow: BuiltFlow,
  inKlaviyo?: { status: 'live' | 'manual' | 'draft' } | null
) {
  const n = flow.emails.length
  if (flow.save?.state === 'saved') {
    const built = `GROS built this: ${counted(flow)}`
    if (inKlaviyo === null)
      return `${built}, saved in Klaviyo. GROS does not see it there right now`
    if (inKlaviyo?.status === 'live') return `${built}. Live in Klaviyo`
    if (inKlaviyo?.status === 'manual')
      return `${built}, saved in Klaviyo. Set to manual there`
    if (inKlaviyo) return `${built}, saved in Klaviyo as a draft. Not turned on`
    // Klaviyo could not be read in full: never "not turned on" on a guess.
    if (flow.save.asked)
      return `${built}, saved in Klaviyo. GROS asked Klaviyo to turn it ${flow.save.asked === 'live' ? 'on' : 'off'} and cannot check it right now`
    if (flow.save.sending === 'live')
      return `${built}, saved in Klaviyo. On when GROS last checked`
    if (flow.save.sending === 'off')
      return `${built}, saved in Klaviyo. Off when GROS last checked`
    return `${built}, saved in Klaviyo. GROS cannot check it there right now`
  }
  if (flow.save?.state === 'saving') return 'GROS is saving this in Klaviyo'
  return flow.ready === n
    ? `GROS built this: ${counted(flow)} ready. Not in Klaviyo yet`
    : `GROS is building this: ${flow.ready} of ${n} ${kinds(flow)} ready`
}

/** The draft flow's own page in Klaviyo. */
export const klaviyoFlowUrl = (id: string) =>
  `https://www.klaviyo.com/flow/${encodeURIComponent(id)}/edit`

/**
 * Where a saved flow stands in Klaviyo (FLOW-104). `klaviyo` is what
 * Klaviyo says right now; without it, or with a status GROS does not know
 * (`unknown`), the page falls back on what Klaviyo last confirmed to GROS.
 */
export type SavedNow =
  'live' | 'manual' | 'off' | 'archived' | 'gone' | 'unknown'
export function savedNow(
  flow: BuiltFlow,
  klaviyo?: FlowNow | 'gone' | null
): SavedNow | null {
  if (flow.save?.state !== 'saved') return null
  if (klaviyo === 'gone') return 'gone'
  if (!klaviyo) return 'unknown'
  if (klaviyo.archived) return 'archived'
  // A status GROS does not know is never shown as off.
  return klaviyo.status === 'other'
    ? 'unknown'
    : klaviyo.status === 'draft'
      ? 'off'
      : klaviyo.status
}

/**
 * FLOW-111: days until the first email of a flow that waits a week or more.
 * The owner has to know that turning it on shows nothing for that long.
 */
const lateDays = (flow: BuiltFlow) => {
  const days = Math.floor(flow.emails[0]!.waitHours / 24)
  return days >= 7 ? days : null
}

function savedWords(flow: BuiltFlow, now: SavedNow) {
  const late = lateDays(flow)
  const starts = sendsWhen(flow.kind)
  switch (now) {
    case 'live':
      return late
        ? `On in Klaviyo. Its first email goes out ${late} days after ${starts}.`
        : `On in Klaviyo. It sends when ${starts}.`
    case 'manual':
      return `Set to manual in Klaviyo: each ${flow.texts ? 'message' : 'email'} waits there until you send it.`
    case 'off':
      return 'Saved in Klaviyo as a draft. It sends nothing until it is turned on.'
    case 'archived':
      return 'Archived in Klaviyo. It sends nothing. Restore it in Klaviyo to use it again, or delete it there to build it again here.'
    case 'gone':
      return goneWords
    default:
      if (flow.save?.asked)
        return `GROS asked Klaviyo to turn this flow ${flow.save.asked === 'live' ? 'on' : 'off'}, and Klaviyo has not confirmed it. GROS cannot check Klaviyo right now: look at the flow in Klaviyo.`
      return flow.save?.sending === 'gone'
        ? goneWords
        : flow.save?.sending === 'live'
          ? 'GROS cannot check Klaviyo right now. When it last checked, this flow was on.'
          : flow.save?.sending === 'off'
            ? 'GROS cannot check Klaviyo right now. When it last checked, this flow was off.'
            : 'GROS saved this in Klaviyo as a draft. It cannot check Klaviyo right now, so it cannot say if the flow is on.'
  }
}

/** The line under the flow's name. */
function standing(flow: BuiltFlow, now: SavedNow | null) {
  const n = flow.emails.length
  const save = flow.save
  if (save?.state === 'saved')
    return `${savedWords(flow, now ?? 'unknown')}${save.note ? ` ${save.note}` : ''}`
  if (save?.state === 'saving')
    return 'GROS is saving this flow in Klaviyo. Reload in a moment. If it stopped halfway, you can go on with it after 10 minutes'
  if (save && flow.ready === n)
    return save.note || 'Not in Klaviyo yet: the last save did not finish'
  return flow.ready === n
    ? `All ${kinds(flow)} are ready. This flow is saved in GROS only, not in Klaviyo yet`
    : `${flow.ready} of ${n} ${kinds(flow)} ready. Your Claude ${flow.texts ? 'makes' : 'designs'} them one by one`
}

/** The message Claude should work on next: the first one that is not ready. */
export const nextEmail = (flow: BuiltFlow) =>
  flow.emails.find((e) => e.state !== 'ready' && e.state !== 'designing') ??
  null

/** What the narrow list says a message is. */
const lineOf = (m: BuiltEmail) => m.text ?? m.subject ?? m.title
const wordsFor = (m: BuiltEmail) =>
  m.channel === 'text' && m.state === 'designing'
    ? 'Claude is writing this'
    : stateWords[m.state]

/**
 * FLOW-102: a flow GROS is building, in the same two panes as a Klaviyo
 * flow: the sequence on the left, the open email beside it.
 */
export function BuiltFlowScreen({
  flow,
  asked,
  version,
  owner,
  store,
  canSave = false,
  lists = null,
  canTurnOn = false,
  klaviyo,
  changes,
  request
}: {
  flow: BuiltFlow
  asked: unknown
  version: unknown
  owner: boolean
  store: { name: string | null; site: string | null }
  /** Save in Klaviyo is offered (FLOW-103, the owner's switch). */
  canSave?: boolean
  /** The lists that can start this flow (FLOW-109); null: it starts from an event. */
  lists?: StartLists | null
  /** Turn on and Turn off are offered (FLOW-104, the owner's switch). */
  canTurnOn?: boolean
  /** A saved flow as Klaviyo has it now; null when Klaviyo cannot say. */
  klaviyo?: FlowNow | 'gone' | null
  /** What the owner asked to change (FLOW-107); null: not readable now. */
  changes: FlowChange[] | null
  /** A fresh key for this page's Ask click. */
  request: string
}) {
  const recipe = recipes[flow.kind]
  const open =
    flow.emails.find((e) => String(e.position) === asked) ??
    nextEmail(flow) ??
    flow.emails[0]!
  const next = nextEmail(flow)
  const done = flow.ready === flow.emails.length
  /** Saved, being saved or maybe made there: not deleted from GROS alone. */
  const inKlaviyo = flow.save?.held ?? false
  const saving =
    owner &&
    canSave &&
    done &&
    flow.save?.state !== 'saving' &&
    flow.save?.state !== 'saved'
  /** Without a list to choose, Save cannot do anything: say what is needed. */
  const noLists = !saving
    ? null
    : (lists?.error ??
      (lists && !lists.lists.length
        ? 'This flow starts when someone joins a list. Make a list in Klaviyo first, then reload this page.'
        : null))
  /** The store has more lists than GROS read. */
  const someLists =
    saving && lists?.more
      ? `These are your first ${lists.lists.length} lists. If yours is not there, tell us.`
      : null
  const now = savedNow(flow, klaviyo)
  const late = lateDays(flow)
  /** Klaviyo says it is gone, or said so last and cannot be asked now. */
  const gone =
    now === 'gone' || (now === 'unknown' && flow.save?.sending === 'gone')
  /**
   * On, or maybe on, as far as GROS can tell: the next click turns it off.
   * A change Klaviyo never confirmed counts as maybe on.
   */
  const on =
    now === 'live' ||
    now === 'manual' ||
    (now === 'unknown' &&
      (flow.save?.sending === 'live' || flow.save?.asked === 'live'))
  return (
    <>
      <section
        aria-label="Flow"
        className="flex flex-wrap items-center justify-between gap-[var(--space-4)] rounded-[var(--radius-lg)] bg-[var(--white)] px-[var(--space-7)] py-[var(--space-4)]"
      >
        <div className="min-w-0">
          <h1 className="type-page-title flex flex-wrap items-center gap-[var(--space-3)] break-words">
            {recipe.name}
            {now === 'live' || now === 'manual' || now === 'off' ? (
              <FlowStatus status={now === 'off' ? 'draft' : now} />
            ) : null}
          </h1>
          <p className="type-caption break-words text-[var(--stone)]">
            {standing(flow, now)}
          </p>
          {late && !on && !gone && now !== 'archived' ? (
            <p className="type-caption mt-1">
              Its first email waits {late} days after an order. It can take that
              long before anyone gets one.
            </p>
          ) : null}
          {noLists || someLists ? (
            <p className="type-caption mt-1">{noLists ?? someLists}</p>
          ) : null}
        </div>
        <div
          className={cn(
            'flex flex-wrap gap-[var(--space-2)]',
            // The list to choose stands above Save: keep the buttons in line.
            saving && lists ? 'items-end' : 'items-start'
          )}
        >
          <ButtonLink
            href={journeyHref}
            label="Back"
            kind="outline"
            size="row"
          />
          {owner && !inKlaviyo && !now ? (
            <ActionButton
              action={deleteBuiltFlow}
              label="Delete"
              kind="outline"
              size="row"
              fields={{ flow: flow.id }}
              confirm={`Delete this flow and its ${kinds(flow)}?`}
            />
          ) : null}
          {owner && next ? (
            <a
              href={messageClaudeUrl(next)}
              target="_blank"
              rel="noreferrer"
              className={buttonClasses('main', 'row')}
            >
              {flow.emails.some((e) => e.state !== 'waiting')
                ? 'Continue in Claude'
                : 'Open in Claude'}
            </a>
          ) : null}
          {saving && !noLists ? (
            <ActionButton
              action={saveBuiltFlow}
              label={
                flow.save?.state === 'paused'
                  ? 'Finish saving in Klaviyo'
                  : flow.save?.state === 'failed'
                    ? 'Try saving again'
                    : 'Save in Klaviyo as a draft'
              }
              size="row"
              fields={{ flow: flow.id }}
            >
              {lists ? (
                <SelectField
                  label="Starts when someone joins"
                  name="list"
                  required
                  defaultValue={lists.preferred ?? ''}
                  options={[
                    ...(lists.preferred
                      ? []
                      : [{ value: '', label: 'Choose a list' }]),
                    ...lists.lists.map((l) => ({ value: l.id, label: l.name }))
                  ]}
                />
              ) : null}
            </ActionButton>
          ) : null}
          {owner && now && gone ? (
            <ActionButton
              action={removeGoneFlow}
              label="Remove from GROS"
              kind="outline"
              size="row"
              fields={{ flow: flow.id }}
              confirm={`Remove this flow from GROS? Its ${kinds(flow)} here are deleted. You can build it again.`}
            />
          ) : null}
          {owner && canTurnOn && now && !gone && now !== 'archived' ? (
            on ? (
              <ActionButton
                action={turnBuiltFlow}
                label="Turn off"
                kind="outline"
                size="row"
                fields={{ flow: flow.id, want: 'off' }}
                confirm="Turn this flow off in Klaviyo? It stops sending."
              />
            ) : (
              <ActionButton
                action={turnBuiltFlow}
                label="Turn on"
                size="row"
                fields={{ flow: flow.id, want: 'live' }}
                confirm={
                  late
                    ? `Turn this flow on in Klaviyo? Its first email goes out ${late} days after ${recipe.startWords}, so it can take that long before anyone gets one.`
                    : `Turn this flow on in Klaviyo? It starts sending when ${sendsWhen(flow.kind)}.`
                }
              />
            )
          ) : null}
          {now && !gone && flow.save?.klaviyoFlow ? (
            <a
              href={klaviyoFlowUrl(flow.save.klaviyoFlow)}
              target="_blank"
              rel="noreferrer"
              className={buttonClasses('outline', 'row')}
            >
              Open in Klaviyo
            </a>
          ) : null}
        </div>
      </section>
      <div className={cn(styles.flow, styles.withChat)}>
        <Card size="small">
          <h2 className="type-page-title">
            {recipe.startWords.replace(/^./, (c) => c.toUpperCase())}
          </h2>
          <ol
            aria-label="Sequence"
            className={cn(
              styles.steps,
              'mt-[var(--space-4)] flex flex-col gap-1'
            )}
          >
            {flow.emails.map((e) => (
              <li key={e.position}>
                <Link
                  href={builtHref(flow.id, e.position)}
                  scroll={false}
                  aria-current={e === open ? 'true' : undefined}
                  aria-label={`${e.channel === 'text' ? 'Text' : 'Email'}, ${emailAt(flow.kind, e.waitHours, e.waitMinutes)}: ${lineOf(e)}, ${wordsFor(e)}`}
                  className={styles.message}
                >
                  <ChannelIcon channel={e.channel ?? 'email'} />
                  <span className="min-w-0 flex-1">
                    <span className="type-label flex justify-between gap-2 font-semibold">
                      <span className="whitespace-nowrap">
                        {emailAt(flow.kind, e.waitHours, e.waitMinutes)}
                      </span>
                      <span
                        className={
                          e.state === 'ready'
                            ? 'text-[var(--forest)]'
                            : 'text-[var(--stone)]'
                        }
                      >
                        {e.channel === 'text' && e.state === 'designing'
                          ? 'Writing'
                          : shortState[e.state]}
                      </span>
                    </span>
                    <span className="type-caption block truncate text-[var(--stone)]">
                      {lineOf(e)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
            {recipe.stopWords ? (
              <li className="type-label px-3 pt-2 text-[var(--stone)]">
                Stops when {recipe.stopWords}
              </li>
            ) : null}
            <li className="type-label px-3 py-2 text-[var(--stone)]">
              {flow.texts
                ? 'Emails only for people who agreed to emails, texts only for people who agreed to texts'
                : 'Only for people who agreed to marketing emails'}
              {recipe.noSubscribers
                ? flow.texts
                  ? '. Not for subscribers'
                  : ', and not for subscribers'
                : ''}
            </li>
          </ol>
        </Card>
        <Card size="small">
          {open.channel === 'text' ? (
            <OpenText flow={flow} text={open} owner={owner} store={store} />
          ) : (
            <OpenEmail
              flow={flow}
              email={open}
              plain={version === 'plain'}
              owner={owner}
              store={store}
            />
          )}
        </Card>
        <ChangePanel
          flow={flow.id}
          email={open}
          changes={changes}
          owner={owner}
          save={flow.save}
          gone={gone}
          request={request}
        />
      </div>
    </>
  )
}

/**
 * FLOW-115: the open text as a phone shows it. The store's name in front and
 * the way to opt out are Klaviyo's, and the link is the reader's own.
 */
function OpenText({
  flow,
  text,
  owner,
  store
}: {
  flow: BuiltFlow
  text: BuiltEmail
  owner: boolean
  store: { name: string | null }
}) {
  return (
    <>
      <h2 className="type-page-title">
        {emailAt(flow.kind, text.waitHours, text.waitMinutes)}, text
      </h2>
      <p className="type-label mt-1 text-[var(--stone)]">{text.title}</p>
      {text.state === 'look' || text.state === 'stopped' ? (
        <p className="type-body mt-[var(--space-3)] break-words">
          {text.state === 'look'
            ? (text.problem ?? 'Claude could not finish this text.')
            : 'Claude stopped before this text was finished. Continue to pick it up where it stopped.'}
        </p>
      ) : null}
      <div className={cn(styles.stagePreview, 'mt-[var(--space-4)]')}>
        {text.text ? (
          <div className="flex w-full flex-col items-center gap-2">
            <p className={cn(styles.text, 'type-body')}>
              {`${store.name ? `${store.name}: ` : ''}${text.text}\n[link]\n\nReply STOP to opt out`}
            </p>
            <p className="type-caption max-w-[420px] text-center text-[var(--stone)]">
              The link opens {recipes[flow.kind].reader.link}. Klaviyo adds your
              store’s name and the opt out line, so they can look a little
              different.
            </p>
          </div>
        ) : (
          <div className="flex max-w-[420px] flex-col items-start gap-[var(--space-3)]">
            <p className="type-body">
              {text.state === 'designing'
                ? 'Claude is writing this text now. It shows here when it is saved.'
                : owner
                  ? 'This text is written in your own Claude. Open it there to start.'
                  : 'The workspace owner starts this text in their Claude.'}
            </p>
            {owner && text.state !== 'designing' ? (
              <a
                href={messageClaudeUrl(text)}
                target="_blank"
                rel="noreferrer"
                className={buttonClasses('outline', 'row')}
              >
                Open this text in Claude
              </a>
            ) : null}
          </div>
        )}
      </div>
    </>
  )
}

function OpenEmail({
  flow,
  email,
  plain,
  owner,
  store
}: {
  flow: BuiltFlow
  email: BuiltEmail
  plain: boolean
  owner: boolean
  store: { name: string | null; site: string | null }
}) {
  const swaps = !!email.html?.includes(cartMarker)
  const { product } = recipes[flow.kind].reader
  return (
    <>
      <h2 className="type-page-title">
        {emailAt(flow.kind, email.waitHours)}, email
      </h2>
      <p className="type-label mt-1 text-[var(--stone)]">{email.title}</p>
      {email.subject ? (
        <>
          <p className="type-body-strong mt-[var(--space-3)] break-words">
            {email.subject}
          </p>
          {email.preview ? (
            <p className="type-caption break-words text-[var(--stone)]">
              {email.preview}
            </p>
          ) : null}
        </>
      ) : null}
      {email.state === 'look' || email.state === 'stopped' ? (
        <p className="type-body mt-[var(--space-3)] break-words">
          {email.state === 'look'
            ? (email.problem ?? 'Claude could not finish this email.')
            : 'Claude stopped before this email was finished. Continue to pick it up where it stopped.'}
        </p>
      ) : null}
      {email.html && swaps ? (
        <nav
          aria-label="Preview"
          className="mt-[var(--space-3)] flex flex-wrap gap-1.5"
        >
          {(
            [
              ['With a product', undefined],
              ['Without product details', 'plain']
            ] as const
          ).map(([label, v]) => (
            <Link
              key={label}
              href={builtHref(flow.id, email.position, v)}
              scroll={false}
              aria-current={plain === !!v ? 'true' : undefined}
              className={cn(styles.way, styles.pick)}
            >
              {label}
            </Link>
          ))}
        </nav>
      ) : null}
      <div className={cn(styles.stagePreview, 'mt-[var(--space-4)]')}>
        {email.html ? (
          <div className="flex w-full flex-col items-center gap-2">
            <iframe
              title={email.subject ?? 'Email'}
              sandbox=""
              referrerPolicy="no-referrer"
              srcDoc={builtPreview(
                email.html,
                plain && swaps ? 'plain' : 'sample',
                store
              )}
              className={styles.design}
            />
            {swaps ? (
              <p className="type-caption text-[var(--stone)]">
                {plain
                  ? 'What a reader gets when Klaviyo has no details of their product'
                  : `The product is a sample. Each reader gets the one they ${product}`}
              </p>
            ) : null}
          </div>
        ) : (
          <div className="flex max-w-[420px] flex-col items-start gap-[var(--space-3)]">
            <p className="type-body">
              {email.state === 'designing'
                ? 'Claude is designing this email now. It shows here when it is saved.'
                : owner
                  ? 'This email is designed in your own Claude. Open it there to start.'
                  : 'The workspace owner starts this email in their Claude.'}
            </p>
            {owner && email.state !== 'designing' ? (
              <a
                href={flowClaudeUrl(email.job)}
                target="_blank"
                rel="noreferrer"
                className={buttonClasses('outline', 'row')}
              >
                Open this email in Claude
              </a>
            ) : null}
          </div>
        )}
      </div>
    </>
  )
}
