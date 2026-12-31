import type { Route } from 'next'
import { ArrowLeft, Check, Square, Zap } from 'lucide-react'
import { ActionButton } from '@/components/gros/action'
import { ButtonLink, buttonClasses } from '@/components/gros/button'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { SelectField } from '@/features/admin/fields'
import type { FlowDefinition } from '@/lib/providers/klaviyo/flow-definitions'
import type { FlowRange } from '@/lib/providers/klaviyo/flow-totals'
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
import { EmailFrame } from './email-frame'
import type { MissingOffer } from './flow-offer'
import { BuiltNumbers, ResultsCard } from './flow-results'
import { BackLink } from './back-to-list'
import styles from './journey.module.css'
import { builtHref, messageClaudeUrl } from './message-link'
import { ChannelIcon, FlowStatus, journeyHref, messageWords } from './parts'
import { emailAt, recipes, sendsWhen } from './recipes'
import type { FlowResults } from './read'
import type { StartLists } from './start-lists'
import type { FlowNow } from './sending'
import { goneWords } from './words'

const stateWords: Record<EmailState, string> = {
  waiting: 'Waiting for your Claude',
  designing: 'Claude is designing this',
  stopped: 'Claude stopped',
  look: 'Needs your look',
  ready: 'Ready'
}

/** A draft with open points for Claude, and nothing for the owner to decide. */
const notFinished = 'Not finished yet'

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
const capital = (words: string) => words.replace(/^./, (c) => c.toUpperCase())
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
 * FLOW-124: the flow in Klaviyo whose numbers the page shows. Null while it
 * is off, archived, gone or not to be checked: then there is nothing to ask.
 */
export function flowWithResults(
  flow: BuiltFlow,
  klaviyo?: FlowNow | 'gone' | null
): string | null {
  const now = savedNow(flow, klaviyo)
  return now === 'live' || now === 'manual'
    ? (flow.save?.klaviyoFlow ?? null)
    : null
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
    : `${flow.ready} of ${n} ${kinds(flow)} ready`
}

/**
 * FLOW-126: what the owner does next to get the flow into Klaviyo and on,
 * while no button on the page says it. Null when one does.
 */
function nextWords(
  flow: BuiltFlow,
  now: SavedNow | null,
  canSave: boolean,
  canTurnOn: boolean
) {
  if (now)
    return now === 'off' && !canTurnOn
      ? 'To start it, open it in Klaviyo and turn it on there.'
      : null
  if (flow.save?.state === 'saving') return null
  const done = flow.ready === flow.emails.length
  if (!canSave)
    return `Saving flows in Klaviyo is not switched on in GROS yet${done ? '' : `. You can finish the ${kinds(flow)} already`}.`
  if (done) return null
  const only = flow.emails.length === 1
  const it = only
    ? `this ${flow.emails[0]!.channel === 'text' ? 'text is' : 'email is'}`
    : `all ${flow.emails.length} ${kinds(flow)} are`
  return `When ${it} ready, a button here saves the flow in Klaviyo as a draft.`
}

/** The message Claude should work on next: the first one that is not ready. */
export const nextEmail = (flow: BuiltFlow) =>
  flow.emails.find((e) => e.state !== 'ready' && e.state !== 'designing') ??
  null

/** What the narrow list says a message is. */
const lineOf = (m: BuiltEmail) => m.text ?? m.subject ?? m.title
const wordsFor = (m: BuiltEmail, reported?: string) =>
  m.channel === 'text' && m.state === 'designing'
    ? 'Claude is writing this'
    : m.state === 'look' && !reported
      ? notFinished
      : stateWords[m.state]

/**
 * FLOW-102, FLOW-119: a flow GROS is building, on one screen: its path on
 * the left, the open message as an inbox shows it, and GROS to talk to.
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
  reported = {},
  offerless = {},
  results = null,
  test = null,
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
  /** What Claude asks the owner to decide on, by job (FLOW-NOTES-001). */
  reported?: Record<string, string>
  /** Emails that should carry a discount and do not, by job (FLOW-SHARP-001). */
  offerless?: Record<string, MissingOffer>
  /** What it did in Klaviyo; it may come after the page (FLOW-124). */
  results?: {
    range: FlowRange
    read: Promise<FlowResults>
    flow: Promise<FlowDefinition | null>
  } | null
  /** Its A/B test (ABT-001), open or finished. */
  test?: string | null
  /** A fresh key for this page's Ask click. */
  request: string
}) {
  const recipe = recipes[flow.kind]
  const open =
    flow.emails.find((e) => String(e.position) === asked) ??
    nextEmail(flow) ??
    flow.emails[0]!
  // The one that is open, when Claude has to go on with it.
  const next =
    open.state === 'look' || open.state === 'stopped' ? open : nextEmail(flow)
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
  const nextStep = owner ? nextWords(flow, now, canSave, canTurnOn) : null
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
        className="flex flex-wrap items-center justify-between gap-[var(--space-4)]"
      >
        <div className="flex min-w-0 flex-1 items-center gap-[var(--space-4)]">
          <BackLink
            href={journeyHref}
            aria-label="Back to Flows"
            className={styles.back}
          >
            <ArrowLeft aria-hidden size={20} strokeWidth={2} />
          </BackLink>
          <div className="min-w-0">
            <h1 className="type-title flex flex-wrap items-center gap-[var(--space-3)] break-words">
              {recipe.name}
              {now === 'live' || now === 'manual' || now === 'off' ? (
                <FlowStatus status={now === 'off' ? 'draft' : now} />
              ) : null}
            </h1>
            <p className="type-label break-words text-[var(--stone)]">
              {standing(flow, now)}
            </p>
            {nextStep ? (
              <p className="type-label text-[var(--stone)]">{nextStep}</p>
            ) : null}
            {late && done && !on && !gone && now !== 'archived' ? (
              <p className="type-label text-[var(--stone)]">
                Its first email goes out {late} days after {recipe.startWords}.
                It can take that long before anyone gets one.
              </p>
            ) : null}
            {noLists || someLists ? (
              <p className="type-label">{noLists ?? someLists}</p>
            ) : null}
          </div>
        </div>
        <div
          className={cn(
            'flex flex-wrap gap-[var(--space-2)]',
            // The list to choose stands above Save: keep the buttons in line.
            saving && lists ? 'items-end' : 'items-start'
          )}
        >
          {owner && !inKlaviyo && !now ? (
            <ActionButton
              action={deleteBuiltFlow}
              label="Delete"
              kind="quiet"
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
          {test || (owner && done && !inKlaviyo && !now) ? (
            <ButtonLink
              href={
                (test
                  ? `/tests/${test}`
                  : `/tests/new?flow=${flow.id}`) as Route
              }
              label="A/B test"
              kind="outline"
              size="row"
            />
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
      {results ? (
        <ResultsCard
          path={`/journey/built/${flow.id}`}
          built={flow.emails}
          {...results}
        />
      ) : null}
      <div className={styles.workspace}>
        <section aria-label="Steps" className={cn(styles.pane, styles.path)}>
          <p className={styles.pathStart}>
            <span aria-hidden className={styles.pathDot}>
              <Zap size={16} strokeWidth={2} />
            </span>
            <span className="type-body-strong">
              {capital(recipe.startWords)}
            </span>
          </p>
          <ol aria-label="Sequence">
            {flow.emails.map((e, place) => (
              <li key={e.position} className={styles.pathStep}>
                <Link
                  href={builtHref(
                    flow.id,
                    e.position,
                    undefined,
                    results?.range
                  )}
                  aria-describedby={results ? `did-${e.position}` : undefined}
                  scroll={false}
                  aria-current={e === open ? 'true' : undefined}
                  aria-label={`${e.channel === 'text' ? 'Text' : 'Email'}, ${emailAt(flow.kind, e.waitHours, e.waitMinutes)}: ${lineOf(e)}${results ? '' : `, ${wordsFor(e, reported[e.job])}`}`}
                  className={styles.pathLink}
                >
                  <span aria-hidden className={styles.pathPicture}>
                    {e.html ? (
                      <iframe
                        title=""
                        tabIndex={-1}
                        loading="lazy"
                        sandbox=""
                        referrerPolicy="no-referrer"
                        srcDoc={builtPreview(e.html, 'sample', store)}
                      />
                    ) : (
                      <ChannelIcon channel={e.channel ?? 'email'} />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="type-body-strong block">
                      {emailAt(flow.kind, e.waitHours, e.waitMinutes)}
                    </span>
                    <span className="type-label line-clamp-2 break-words">
                      {lineOf(e)}
                    </span>
                    {results ? (
                      // It is on: what it did, in place of "Ready".
                      <span
                        id={`did-${e.position}`}
                        className="type-caption mt-1 block min-h-[1lh]"
                      >
                        <BuiltNumbers
                          {...results}
                          built={flow.emails}
                          place={place}
                        />
                      </span>
                    ) : (
                      <span
                        className={cn(
                          'type-caption mt-1 flex items-center gap-1',
                          e.state === 'ready'
                            ? 'text-[var(--forest)]'
                            : 'text-[var(--stone)]'
                        )}
                      >
                        {e.state === 'ready' ? (
                          <Check aria-hidden size={14} strokeWidth={2.5} />
                        ) : null}
                        {e.channel === 'text' && e.state === 'designing'
                          ? 'Writing'
                          : e.state === 'look' && !reported[e.job]
                            ? notFinished
                            : shortState[e.state]}
                      </span>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
          {recipe.stopWords ? (
            <p className={cn(styles.pathStart, 'text-[var(--stone)]')}>
              <span aria-hidden className={cn(styles.pathDot, styles.pathStop)}>
                <Square size={12} strokeWidth={2.5} />
              </span>
              <span className="type-label">Stops when {recipe.stopWords}</span>
            </p>
          ) : null}
          <p className="type-caption mt-auto pt-[var(--space-5)] text-[var(--stone)]">
            {flow.texts
              ? 'Emails only for people who agreed to emails, texts only for people who agreed to texts'
              : 'Only for people who agreed to marketing emails'}
            {recipe.noSubscribers
              ? flow.texts
                ? '. Not for subscribers'
                : ', and not for subscribers'
              : ''}
          </p>
        </section>
        <section
          aria-label={open.channel === 'text' ? 'Open text' : 'Open email'}
          className={styles.pane}
        >
          {open.channel === 'text' ? (
            <OpenText
              flow={flow}
              text={open}
              reported={reported[open.job]}
              owner={owner}
              store={store}
            />
          ) : (
            <OpenEmail
              flow={flow}
              email={open}
              reported={reported[open.job]}
              offerless={offerless[open.job]}
              plain={version === 'plain'}
              range={results?.range}
              owner={owner}
              store={store}
            />
          )}
        </section>
        <ChangePanel
          flow={flow}
          email={open}
          changes={changes}
          owner={owner}
          gone={gone}
          archived={now === 'archived'}
          request={request}
        />
      </div>
    </>
  )
}

/** The open message as an inbox shows it: who it is from, and its subject. */
function MessageHead({
  flow,
  message,
  reported,
  store,
  children
}: {
  flow: BuiltFlow
  message: BuiltEmail
  /** What Claude asks the owner to decide on. */
  reported?: string
  store: { name: string | null }
  children?: React.ReactNode
}) {
  const text = message.channel === 'text'
  const from = store.name ?? 'Your store'
  const problem =
    message.state === 'look'
      ? (reported ??
        // Beside a draft that shows, notes for Claude are not the owner's.
        (message.html || message.text
          ? null
          : `Claude could not finish this ${text ? 'text' : 'email'}.`))
      : message.state === 'stopped'
        ? `Claude stopped before this ${text ? 'text' : 'email'} was finished. Continue to pick it up where it stopped.`
        : null
  return (
    <header className={styles.inbox}>
      <h2 className="sr-only">
        {emailAt(flow.kind, message.waitHours, message.waitMinutes)},{' '}
        {text ? 'text' : 'email'}
      </h2>
      <span aria-hidden className={styles.sender}>
        {from.charAt(0).toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <p className="type-caption text-[var(--stone)]">{from}</p>
        <p className="type-heading break-words">
          {message.subject ?? message.title}
        </p>
        {message.preview ? (
          <p className="type-label break-words text-[var(--stone)]">
            {message.preview}
          </p>
        ) : null}
        {problem ? (
          <p className="type-body mt-[var(--space-2)] break-words">{problem}</p>
        ) : null}
        {children}
      </div>
    </header>
  )
}

/** Nothing to show yet: where it is made, and the way there. */
function NotMadeYet({
  message,
  owner
}: {
  message: BuiltEmail
  owner: boolean
}) {
  const text = message.channel === 'text'
  const it = text ? 'text' : 'email'
  return (
    <div className={styles.notYet}>
      <span aria-hidden className={styles.icon}>
        <ChannelIcon channel={message.channel ?? 'email'} />
      </span>
      <p className="type-body max-w-[340px]">
        {message.state === 'designing'
          ? `Claude is ${text ? 'writing' : 'designing'} this ${it} now. It shows here when it is saved.`
          : owner
            ? `This ${it} is ${text ? 'written' : 'designed'} in your own Claude. Open it there to start.`
            : `The workspace owner starts this ${it} in their Claude.`}
      </p>
      {owner && message.state !== 'designing' ? (
        <a
          href={messageClaudeUrl(message)}
          target="_blank"
          rel="noreferrer"
          className={buttonClasses('outline', 'row')}
        >
          Open this {it} in Claude
        </a>
      ) : null}
    </div>
  )
}

/**
 * FLOW-115: the open text as a phone shows it. The store's name in front and
 * the way to opt out are Klaviyo's, and the link is the reader's own.
 */
function OpenText({
  flow,
  text,
  reported,
  owner,
  store
}: {
  flow: BuiltFlow
  text: BuiltEmail
  reported?: string
  owner: boolean
  store: { name: string | null }
}) {
  return (
    <>
      <MessageHead
        flow={flow}
        message={text}
        reported={reported}
        store={store}
      />
      {text.text ? (
        <div className={styles.notYet}>
          <p className={cn(styles.text, 'type-body text-left')}>
            {`${store.name ? `${store.name}: ` : ''}${text.text}\n[link]\n\nReply STOP to opt out`}
          </p>
          <p className="type-caption max-w-[420px] text-[var(--stone)]">
            The link opens {recipes[flow.kind].reader.link}. Klaviyo adds your
            store’s name and the opt out line, so they can look a little
            different.
          </p>
        </div>
      ) : (
        <NotMadeYet message={text} owner={owner} />
      )}
    </>
  )
}

/** Why this email has no discount, and what the owner can do about it. */
function NoDiscount({
  missing: { code, why },
  owner,
  canAsk
}: {
  missing: MissingOffer
  owner: boolean
  /** Talk to GROS can change this email now. */
  canAsk: boolean
}) {
  return (
    <p className="type-body mt-[var(--space-2)] break-words">
      This email has no discount yet.{' '}
      {code
        ? `Your code ${code.code} (${code.percent}% off) fits.${
            owner && canAsk
              ? ' Write “Add the discount” to GROS on this page.'
              : ''
          }`
        : `${why} It needs a code without an end date.`}{' '}
      {!code && owner ? (
        <Link href="/brand/offers?edit=1" className="underline">
          Add a code
        </Link>
      ) : null}
    </p>
  )
}

function OpenEmail({
  flow,
  email,
  reported,
  offerless,
  plain,
  range,
  owner,
  store
}: {
  flow: BuiltFlow
  email: BuiltEmail
  reported?: string
  offerless?: MissingOffer
  plain: boolean
  range?: FlowRange
  owner: boolean
  store: { name: string | null; site: string | null }
}) {
  const swaps = !!email.html?.includes(cartMarker)
  const { product } = recipes[flow.kind].reader
  return (
    <>
      <MessageHead
        flow={flow}
        message={email}
        reported={reported}
        store={store}
      >
        {offerless ? (
          <NoDiscount
            missing={offerless}
            owner={owner}
            canAsk={email.state === 'ready' || email.state === 'look'}
          />
        ) : null}
        {email.html && swaps ? (
          <>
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
                  href={builtHref(flow.id, email.position, v, range)}
                  scroll={false}
                  aria-current={plain === !!v ? 'true' : undefined}
                  className={cn(styles.way, styles.pick)}
                >
                  {label}
                </Link>
              ))}
            </nav>
            <p className="type-caption mt-[var(--space-2)] text-[var(--stone)]">
              {plain
                ? 'What a reader gets when Klaviyo has no details of their product'
                : `The product is a sample. Each reader gets the one they ${product}`}
            </p>
          </>
        ) : null}
      </MessageHead>
      {email.html ? (
        <EmailFrame
          title={email.subject ?? 'Email'}
          html={builtPreview(
            email.html,
            plain && swaps ? 'plain' : 'sample',
            store
          )}
        />
      ) : (
        <NotMadeYet message={email} owner={owner} />
      )}
    </>
  )
}
