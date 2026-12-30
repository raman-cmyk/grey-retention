import type { Route } from 'next'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { count } from '@/features/audiences/insights'
import { money, percent } from '@/features/results/results-screen'
import { cn } from '@/lib/utils'
import type { FlowRange, FlowTotal } from '@/lib/providers/klaviyo/flow-totals'
import { builtChannels, type BuiltFlow } from './built'
import { builtLine } from './built-screen'
import { flowStateHref } from './flow-screen'
import {
  builtRow,
  flowGroups,
  isMissing,
  knownFlows,
  type FlowGroup,
  type FlowType
} from './flow-types'
import {
  FlowsList,
  FlowsMap,
  WhenNumbers,
  type FoundFlow,
  type MapGroup
} from './flows-browser'
import styles from './journey.module.css'
import {
  clickRate,
  type ListedFlow,
  type LiveFlows,
  type LiveRow
} from './live'
import { stages, type FlowCard, type SlotKey, type StageView } from './map'
import { builtHref } from './message-link'
import type { CrossSell } from './missing'
import {
  ChannelIcon,
  FlowArrow,
  FlowIcon,
  flowHref,
  journeyHref,
  messageWords,
  setupHref
} from './parts'
import {
  countedWho,
  shortCount,
  type CountedStage,
  type JourneyPeople
} from './people'
import type { JourneyRead } from './read'
import { recipes } from './recipes'
import type { FlowTemplate } from './templates'
import type { SitePopups } from './site-popups'
import { ownFlowIcon, slotIcons, stageIcons } from './slot-icons'
import { popupsCaption, Visitors } from './visitors'

/** The group of customers a flow is for. */
const stageOf = (slot: SlotKey | null) =>
  stages.find((s) => s.slots.some((x) => x.key === slot))?.key ?? null

/**
 * FLOW-ONE-001: the customer journey and the store's flows on one page: how
 * many kinds of flow are built, which are missing, and every flow.
 */
export function FlowsScreen({
  journey,
  live,
  range,
  currency,
  notes = [],
  retry = false,
  popups = null,
  built = [],
  canBuild = true,
  people = null,
  counting = false,
  uncounted = null,
  crossSell = null,
  templates
}: {
  journey: JourneyRead
  live: LiveFlows
  range: FlowRange
  /** The Klaviyo account's; null: plain amounts. */
  currency: string | null
  /** Why there are no numbers, or what is missing from the list. */
  notes?: string[]
  /** Offer to ask Klaviyo again. */
  retry?: boolean
  /** FLOW-110: the popups on the store's website; null when not read. */
  popups?: SitePopups | null
  /** The flows GROS is building for the store. */
  built?: BuiltFlow[]
  /** Only the owner builds a flow, while GROS's switch is on. */
  canBuild?: boolean
  /** FLOW-112: how many people are in each group; null: not counted. */
  people?: JourneyPeople | null
  /** The first count is under way. */
  counting?: boolean
  /** Why the people are not counted, in the owner's words. */
  uncounted?: string | null
  /** CAMP-NEXT-001: two products whose one campaign was already made. */
  crossSell?: CrossSell | null
  /** What Add new flow offers. */
  templates?: FlowTemplate[]
}) {
  const groups = flowGroups(journey, built, crossSell, templates)
  const groupOf = (key: string) => groups.find((g) => g.key === key)!
  const all = groups.reduce((n, g) => n + g.all, 0)
  const done = groups.reduce((n, g) => n + g.built, 0)
  // With a flow not read, one that seems missing may be there.
  const word = journey.complete ? 'built' : 'found'
  const countOf = (g: FlowGroup) => `${g.built} of ${g.all} ${word}`
  const totals = new Map(live.rows.map((r) => [r.id, r.total]))
  return (
    <>
      {notes.length ? (
        <div className="flex flex-wrap items-center gap-[var(--space-4)]">
          <div>
            {notes.map((note) => (
              <p key={note} className="type-body">
                {note}
              </p>
            ))}
          </div>
          {retry ? (
            <ButtonLink
              href={`${journeyHref}?days=${range}` as Route}
              label="Try again"
              kind="outline"
              size="row"
            />
          ) : null}
        </div>
      ) : null}
      <WhenNumbers>
        <Numbers live={live} range={range} currency={currency} />
      </WhenNumbers>
      <section
        aria-label="Flows built"
        className="rounded-[var(--radius-lg)] bg-[var(--white)] p-[var(--space-6)]"
      >
        <div className="flex flex-wrap items-center gap-[var(--space-5)] px-1">
          <h1 className="type-number-md">
            {done} of {all} flows {word}
          </h1>
          <div aria-hidden className={styles.count}>
            {Array.from({ length: all }, (_, i) => (
              <span key={i} data-built={i < done} />
            ))}
          </div>
        </div>
        <FlowsMap
          groups={journey.stages.map((s): MapGroup => {
            const group = groupOf(s.key)
            const n = s.key === 'visitors' ? null : (people?.[s.key] ?? null)
            return {
              key: s.key,
              name: s.name,
              part: s.part,
              who:
                n === null
                  ? s.who
                  : (countedWho[s.key as CountedStage] ?? s.who),
              circle: <InCircle stage={s.key} people={n} />,
              count: s.slots.length ? countOf(group) : popupsCaption(popups),
              short: journey.complete && group.built < group.all,
              tiles: s.slots.length
                ? group.types.map((t) => tileOf(t, totals, currency, canBuild))
                : [popupTile(popups)]
            }
          })}
        />
      </section>
      {counting ? (
        <p className="type-caption text-[var(--stone)]">
          Counting your customers. Open this page again in a minute
        </p>
      ) : uncounted ? (
        <p className="type-caption text-[var(--stone)]">{uncounted}</p>
      ) : null}
      {!journey.complete ? (
        <p className="type-caption text-[var(--stone)]">
          GROS has not read all of your flows yet, so some may be missing here
        </p>
      ) : null}
      <FlowsList
        groups={journey.stages
          .filter((s) => s.slots.length)
          .map((s) => ({
            key: s.key,
            name: s.name,
            people: s.people,
            count: countOf(groupOf(s.key))
          }))}
        types={groups.flatMap((g) =>
          g.types.map((t) => ({ key: t.key, name: t.full, flows: t.flows }))
        )}
        live={live.rows.map((row) => ({
          key: row.id,
          stage: stageOf(row.slot),
          words: words(row.name, row.place),
          row: <Row row={row} currency={currency} range={range} />
        }))}
        drafts={draftRows(journey, live.drafts, built)}
        // Only a whole list can say that nothing is live.
        noneLive={notes.length ? 'No live flow found' : 'No flow is live yet'}
        visitors={<Visitors popups={popups} />}
      />
    </>
  )
}

/** How many people are in a group; its icon where they are not counted. */
function InCircle({
  stage,
  people
}: {
  stage: StageView['key']
  people: number | null
}) {
  const Mark = stageIcons[stage]
  if (people === null) return <Mark aria-hidden size={22} strokeWidth={2} />
  return (
    <>
      <span aria-hidden>{shortCount(people)}</span>
      <span className="sr-only">
        {people === 1 ? '1 person' : `${count(people)} people`},{' '}
      </span>
    </>
  )
}

function tileOf(
  type: FlowType,
  totals: Map<string, FlowTotal | null>,
  currency: string | null,
  canBuild: boolean
): MapGroup['tiles'][number] {
  const { key, name, full, state, template, list } = type
  const tile = { key, name, template, list, href: null }
  // What is said holds what is seen, for an owner who speaks to the page.
  const whole = full.toLowerCase().includes(name.toLowerCase())
    ? full
    : `${name}, ${full}`
  if (isMissing(type)) {
    const line =
      key === 'crossSell'
        ? 'See template'
        : state === 'connect'
          ? 'Connect'
          : state === 'unread'
            ? 'Not found yet'
            : canBuild
              ? 'Build it'
              : 'See template'
    return {
      ...tile,
      line,
      mark: 'gap',
      spoken: `${line}: ${whole}`,
      href:
        state === 'connect'
          ? (`${setupHref}?signal=${type.signal}` as Route)
          : null
    }
  }
  // Only the flows that are on have numbers.
  const sales = type.flows
    .filter((id) => totals.has(id))
    .map((id) => totals.get(id)?.sales ?? null)
  const line =
    state === 'draft'
      ? 'Draft'
      : state === 'shared'
        ? 'Shared'
        : !sales.length || sales.includes(null)
          ? 'Live'
          : money(
              Math.round(sales.reduce<number>((n, s) => n + (s ?? 0), 0)),
              currency
            )!
  return {
    ...tile,
    line,
    mark: list,
    spoken: `${whole}, ${state === 'shared' ? `shared, in another flow of yours${list === 'draft' ? ' that is not on' : ''}` : state === 'live' && line !== 'Live' ? `live, ${line}` : line.toLowerCase()}`
  }
}

function popupTile(popups: SitePopups | null): MapGroup['tiles'][number] {
  const tile = {
    key: 'popup' as const,
    name: 'Popup',
    template: null,
    list: 'live' as const,
    href: '/popups' as Route
  }
  if (popups?.live.length) {
    const known = popups.live.map((p) => p.stats?.submissions)
    const line = known.every((n) => n !== undefined)
      ? `${count(known.reduce((sum, n) => sum + n!, 0))} sign-ups`
      : 'Live'
    return { ...tile, line, mark: 'live', spoken: `Popup, live, ${line}` }
  }
  const line = !popups || popups.unread ? 'Not checked' : 'Make one'
  return { ...tile, line, mark: 'gap', spoken: `${line}: Popup` }
}

/** What the live flows did, all together and by group. */
function Numbers({
  live: { rows, total },
  range,
  currency
}: {
  live: LiveFlows
  range: FlowRange
  currency: string | null
}) {
  const amount = (n: number) => money(Math.round(n), currency)
  const bars = [
    ...stages.map((s) => ({ key: s.key as string | null, name: s.name })),
    { key: null, name: 'Other flows' }
  ]
    .map((g) => ({
      ...g,
      sales: rows
        .filter((r) => stageOf(r.slot) === g.key)
        .reduce((n, r) => n + (r.total?.sales ?? 0), 0)
    }))
    .filter((g) => g.sales > 0)
    .sort((a, b) => b.sales - a.sales)
  return (
    <Card label="Numbers">
      <div className={styles.numbers}>
        <dl className="flex flex-col gap-[var(--space-6)]">
          {total ? (
            <div>
              <dt className="type-body-strong">
                Sales from flows, last {range} days
              </dt>
              <dd className="type-number-xl mt-[var(--space-3)]">
                {amount(total.sales)}
              </dd>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-x-[48px] gap-y-[var(--space-5)]">
            {total ? (
              <>
                <Total name="Messages sent" value={count(total.sent)} />
                <Total
                  name="Clicked"
                  value={percent(clickRate(total)) ?? 'None yet'}
                />
              </>
            ) : null}
            <Total name="Flows live" value={count(rows.length)} />
          </div>
        </dl>
        {total && bars.length ? (
          <div>
            <h2 className="type-body-strong">Sales by segment</h2>
            <ul className={cn(styles.bars, 'type-body mt-[var(--space-3)]')}>
              {bars.map((bar) => (
                <li key={bar.name}>
                  <span>{bar.name}</span>
                  <span aria-hidden>
                    <span
                      style={{
                        width: `${(100 * bar.sales) / bars[0]!.sales}%`
                      }}
                    />
                  </span>
                  <span className="font-semibold">{amount(bar.sales)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Card>
  )
}

function Total({ name, value }: { name: string; value: string }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="type-caption text-[var(--stone)]">{name}</dt>
      <dd className="type-title">{value}</dd>
    </div>
  )
}

/** A longer flow shows its first messages; the words count them all. */
const shownMarks = 6
/** What a flow sends: a mark for each message, and the count in words. */
function Sends({ channels }: { channels: FlowCard['channels'] }) {
  // Nothing is known about a flow Klaviyo did not give in full.
  if (!channels.length) return <span />
  return (
    <div className="type-caption text-[var(--stone)]">
      <span aria-hidden className={cn(styles.sequence, 'mb-1')}>
        {channels.slice(0, shownMarks).map((channel, i) => (
          <span key={i}>
            <ChannelIcon channel={channel} />
          </span>
        ))}
      </span>
      {messageWords(channels)}
    </div>
  )
}

function Row({
  row,
  currency,
  range
}: {
  row: LiveRow
  currency: string | null
  range: FlowRange
}) {
  const { total } = row
  const numbers = total
    ? [
        ['Sent', count(total.sent)],
        ['Clicked', percent(clickRate(total)) ?? 'None yet'],
        ['Sales', money(Math.round(total.sales), currency)]
      ]
    : []
  return (
    <div className={styles.liveRow}>
      <FlowIcon icon={row.slot ? slotIcons[row.slot] : ownFlowIcon} on />
      <Named name={row.name} line={row.place} />
      <Sends channels={row.channels} />
      <dl className={styles.liveNumbers}>
        {numbers.map(([name, value]) => (
          <div key={name} className="flex flex-col-reverse">
            <dt className="type-caption text-[var(--stone)]">{name}</dt>
            <dd className="type-heading">{value}</dd>
          </div>
        ))}
      </dl>
      <FlowArrow
        href={flowStateHref(row.id, {}, null, range)}
        name={row.name}
      />
    </div>
  )
}

function Named({ name, line }: { name: string; line: string }) {
  return (
    <div>
      <h4 className="type-body-strong break-words">{name}</h4>
      <p className="type-caption mt-0.5 text-[var(--stone)]">{line}</p>
    </div>
  )
}

/** What a search looks in. */
const words = (...parts: string[]) => parts.join(' ').toLowerCase()

/**
 * FLOW-FIND-001: the flows that are not on. The store's own in Klaviyo, and
 * those GROS built, also before they are in Klaviyo; each one shows once.
 */
function draftRows(
  journey: JourneyRead,
  drafts: ListedFlow[],
  built: BuiltFlow[]
): FoundFlow[] {
  const known = knownFlows(journey)
  const saved = new Map(built.map((f) => [f.save?.klaviyoFlow, f]))
  return [
    ...built
      .filter((f) => builtRow(f, known) === f.id)
      .map((f) => {
        const { slot } = recipes[f.kind]
        // Gone from Klaviyo only when every flow was read.
        const line = builtLine(f, journey.complete ? null : undefined)
        return {
          key: f.id,
          stage: stageOf(slot),
          words: words(f.name, line),
          row: (
            <DraftRow
              slot={slot}
              name={f.name}
              line={line}
              channels={builtChannels(f)}
              href={builtHref(f.id)}
            />
          )
        }
      }),
    ...drafts.map((flow) => {
      const mine = saved.get(flow.id)
      return {
        key: flow.id,
        stage: stageOf(flow.slot),
        words: words(flow.name, flow.place, mine?.name ?? ''),
        row: (
          <DraftRow
            slot={flow.slot}
            name={mine?.name ?? flow.name}
            line={
              mine
                ? builtLine(mine, flow)
                : flow.status === 'manual'
                  ? `${flow.place} · Set to manual in Klaviyo`
                  : flow.place
            }
            channels={flow.channels}
            href={mine ? builtHref(mine.id) : flowHref(flow.id)}
          />
        )
      }
    })
  ]
}

function DraftRow({
  slot,
  name,
  line,
  channels,
  href
}: {
  slot: ListedFlow['slot']
  name: string
  line: string
  channels: FlowCard['channels']
  href: Route
}) {
  return (
    <div className={styles.liveRow} data-draft>
      <FlowIcon icon={slot ? slotIcons[slot] : ownFlowIcon} on={false} />
      <Named name={name} line={line} />
      <Sends channels={channels} />
      <FlowArrow href={href} name={name} />
    </div>
  )
}
