import type { Route } from 'next'
import { MessageCircle, Users } from 'lucide-react'
import { ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { count } from '@/features/audiences/insights'
import { cn } from '@/lib/utils'
import { buildFlow } from './actions'
import { builtChannels, type BuiltFlow } from './built'
import { builtHref, builtLine } from './built-screen'
import {
  parts,
  type FlowCard,
  type PartKey,
  type SlotView,
  type StageView
} from './map'
import styles from './journey.module.css'
import {
  ChannelIcon,
  flowHref,
  messageWords,
  Row,
  setupHref,
  templatesHref
} from './parts'
import {
  countedWho,
  shortCount,
  type CountedStage,
  type JourneyPeople
} from './people'
import type { JourneyRead } from './read'
import { crossSellMissing, missingFlows, type CrossSell } from './missing'
import { recipes, type FlowKind } from './recipes'
import type { SitePopups } from './site-popups'
import { templateFor } from './templates'
import { popupsCaption, Visitors } from './visitors'

const stageHref = (key: string) => `/journey?stage=${key}` as Route

/** Where the arch is at `t` (0 to 1): percent across, pixels down. */
const across = (t: number) => 6 + t * 88
const down = (t: number) => 95 + 213 * (2 * t - 1) ** 2
/** The arch between two places, as one curve. */
function curve(a: number, b: number) {
  const bend =
    (1 - a) * (1 - b) * 308 + ((1 - a) * b + a * (1 - b)) * -118 + a * b * 308
  return `M${across(a)} ${down(a)} Q${across((a + b) / 2)} ${bend} ${across(b)} ${down(b)}`
}
const dotSize = 68

/** FLOW-102: what the owner may build here, and what GROS is building. */
export type Building = {
  flows: BuiltFlow[]
  /** A fresh key for this page's Build click; null when Build is not offered. */
  request: string | null
}
const kindOf = (slot: SlotView) =>
  (Object.keys(recipes) as FlowKind[]).find(
    (kind) => recipes[kind].slot === slot.key
  )

/** What is live in a stage; null while its popups are not known. */
const dotNumber = (stage: StageView, popups: SitePopups | null) =>
  stage.slots.length
    ? stage.live
    : popups?.live.length || (popups && !popups.unread && !popups.tools.length)
      ? popups.live.length
      : null

export function JourneyScreen({
  journey,
  stage,
  popups = null,
  building = { flows: [], request: null },
  people = null,
  counting = false,
  crossSell = null
}: {
  journey: JourneyRead
  stage: unknown
  /** FLOW-110: the popups on the store's website; null when not read. */
  popups?: SitePopups | null
  building?: Building
  /** FLOW-112: how many people are in each group; null: not counted. */
  people?: JourneyPeople | null
  /** The first count is under way. */
  counting?: boolean
  /** CAMP-NEXT-001: two products whose one campaign was already made. */
  crossSell?: CrossSell | null
}) {
  const { stages } = journey
  const missing = missingFlows(
    journey,
    new Set(building.flows.map((f) => recipes[f.kind].slot))
  )
  const pair =
    crossSell && crossSellMissing(journey, crossSell) ? crossSell : null
  const missingIn = (s: StageView) =>
    s.slots.filter((slot) => missing.has(slot.key)).length +
    (pair && s.key === 'first' ? 1 : 0)
  const peopleIn = (key: StageView['key']) =>
    key === 'visitors' ? null : (people?.[key] ?? null)
  // Without any number of people the circles count the live flows.
  const counted = stages.some((s) => peopleIn(s.key) !== null)
  const open =
    stages.find((s) => s.key === stage) ??
    stages.find((s) => s.key === 'left') ??
    stages[0]!
  const openPeople = peopleIn(open.key)
  const at = (i: number) =>
    stages.length === 1 ? 0.5 : i / (stages.length - 1)
  const parted = (Object.keys(parts) as PartKey[]).map((key) => {
    const mine = stages.flatMap((s, i) => (s.part === key ? [i] : []))
    const half = 0.5 / (stages.length - 1)
    return {
      key,
      from: Math.max(0, at(mine[0]!) - half),
      to: Math.min(1, at(mine.at(-1)!) + half),
      middle: (at(mine[0]!) + at(mine.at(-1)!)) / 2
    }
  })
  return (
    <>
      <Card label="Customer journey">
        <div className={styles.arch}>
          <svg
            aria-hidden
            className={styles.curve}
            viewBox="0 0 100 420"
            preserveAspectRatio="none"
          >
            {parted.map((part) => (
              <path
                key={part.key}
                d={curve(part.from, part.to)}
                fill="none"
                stroke={part.key === 'bought' ? 'var(--lime)' : 'var(--line)'}
                strokeWidth="12"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          {parted.map((part) => (
            <p
              key={part.key}
              aria-hidden
              className={cn(
                styles.part,
                'type-label font-semibold text-[var(--stone)]'
              )}
              data-part={part.key}
              style={
                part.key === 'bought'
                  ? { left: `${across(part.middle)}%` }
                  : undefined
              }
            >
              {parts[part.key]}
            </p>
          ))}
          <nav aria-label="Customer journey" className={styles.stages}>
            {stages.map((s, i) => (
              <Link
                key={s.key}
                href={stageHref(s.key)}
                scroll={false}
                aria-current={s === open ? 'true' : undefined}
                className={styles.stage}
                style={{
                  left: `${across(at(i))}%`,
                  top: Math.round(down(at(i)) - dotSize / 2)
                }}
              >
                <span className={cn(styles.dot, 'type-heading')}>
                  <InCircle
                    visitors={!s.slots.length}
                    live={dotNumber(s, popups)}
                    people={peopleIn(s.key)}
                    counted={counted}
                  />
                </span>
                <span className="type-body-strong">{s.name}</span>
                <span className="type-caption text-[var(--stone)]">
                  {!s.slots.length
                    ? popupsCaption(popups)
                    : journey.complete
                      ? `${s.live} of ${s.slots.length} live`
                      : `${s.live} live found`}
                </span>
                {missingIn(s) ? (
                  <span className="type-caption text-[var(--ink)]">
                    {missingIn(s)} missing
                  </span>
                ) : null}
              </Link>
            ))}
          </nav>
          <div className={styles.now}>
            {openPeople !== null ? (
              <p className="type-number-xl">{count(openPeople)}</p>
            ) : open.slots.length ? (
              <p className="type-number-xl">
                {journey.complete
                  ? `${open.live} of ${open.slots.length}`
                  : open.live}
              </p>
            ) : null}
            <p className="type-heading mt-[var(--space-3)] text-[20px]">
              {!open.slots.length || openPeople !== null
                ? open.name
                : journey.complete
                  ? `flows live for ${open.people}`
                  : `live found for ${open.people}`}
            </p>
            <p className="type-body text-[var(--stone)]">
              {openPeople !== null
                ? (countedWho[open.key as CountedStage] ?? open.who)
                : open.who}
            </p>
          </div>
        </div>
      </Card>
      {counting ? (
        <p className="type-caption text-[var(--stone)]">
          Counting your customers. Open this page again in a minute
        </p>
      ) : null}
      {open.slots.length ? (
        <Stage
          stage={open}
          complete={journey.complete}
          // A flow GROS could not place may be the one that seems missing.
          placedAll={!journey.other.length}
          building={building}
          missing={missing}
          crossSell={open.key === 'first' ? pair : null}
        />
      ) : (
        <Visitors popups={popups} />
      )}
      {!journey.complete ? (
        <p className="type-caption text-[var(--stone)]">
          GROS has not read all of your flows yet, so some may be missing here
        </p>
      ) : null}
    </>
  )
}

/** A group's people, or its live flows; a mark where neither is known. */
function InCircle({
  visitors,
  live,
  people,
  counted
}: {
  visitors: boolean
  live: number | null
  people: number | null
  /** The other circles show people, so a number of flows would mislead. */
  counted: boolean
}) {
  if (people !== null)
    return (
      <>
        <span aria-hidden>{shortCount(people)}</span>
        <span className="sr-only">
          {people === 1 ? '1 person' : `${count(people)} people`},{' '}
        </span>
      </>
    )
  if (live !== null && !counted) return <span aria-hidden>{live}</span>
  const Mark = visitors ? MessageCircle : Users
  return <Mark aria-hidden size={24} strokeWidth={2} />
}

function Stage({
  stage,
  complete,
  placedAll,
  building,
  missing,
  crossSell
}: {
  stage: StageView
  complete: boolean
  placedAll: boolean
  building: Building
  missing: ReadonlySet<SlotView['key']>
  crossSell: CrossSell | null
}) {
  const nextOrder = templateFor('again')
  // One kind of template fits the whole stage: open the page on it.
  const groups = new Set(
    stage.slots.flatMap((slot) => templateFor(slot.key)?.group ?? [])
  )
  const [group] = groups
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-[var(--space-3)]">
        <h2 className="type-number-md">{`Flows for ${stage.people}`}</h2>
        <ButtonLink
          href={
            groups.size === 1
              ? (`${templatesHref}?kind=${group}` as Route)
              : templatesHref
          }
          label="Browse templates"
          kind="outline"
          size="row"
        />
      </div>
      <ul className="gros-rows mt-[var(--space-5)] flex flex-col">
        {stage.slots.flatMap((slot) => {
          const kind = kindOf(slot)
          const built = building.flows.filter((f) => f.kind === kind)
          // A flow GROS saved in Klaviyo shows once, as the one GROS built.
          const saved = new Set(built.map((f) => f.save?.klaviyoFlow))
          const theirs = slot.flows.filter((f) => !saved.has(f.id))
          return [
            ...theirs.map((f) => (
              <FlowRow
                key={f.id}
                flow={f}
                title={slot.name}
                line={
                  // It is there, but it sends nothing until it is on.
                  missing.has(slot.key)
                    ? `${missingWords} until “${f.name}” is live`
                    : f.name
                }
              />
            )),
            ...built.map((f) => (
              <Row
                key={f.id}
                title={slot.name}
                status={
                  slot.flows.find((k) => k.id === f.save?.klaviyoFlow)?.status
                }
                sends={<Sends channels={builtChannels(f)} />}
                line={builtLine(
                  f,
                  // Its status is Klaviyo's, read just now; gone only
                  // when every flow was read and it is not among them.
                  slot.flows.find((k) => k.id === f.save?.klaviyoFlow) ??
                    (complete ? null : undefined)
                )}
              >
                <ButtonLink
                  href={builtHref(f.id)}
                  label="Open"
                  kind="outline"
                  size="row"
                />
              </Row>
            )),
            ...(theirs.length || built.length
              ? []
              : [
                  <EmptySlot
                    key={slot.key}
                    slot={slot}
                    complete={complete}
                    placedAll={placedAll}
                    gap={missing.has(slot.key)}
                    build={
                      kind &&
                      complete &&
                      building.request &&
                      !slot.beside.length
                        ? { kind, request: building.request }
                        : null
                    }
                  />
                ])
          ]
        })}
        {crossSell ? (
          <Row
            title={`Bought ${crossSell.bought}`}
            line={`Show ${crossSell.show} to new buyers`}
            sends={<span className="text-[var(--ink)]">{missingWords}</span>}
          >
            {nextOrder ? (
              <ButtonLink
                href={`${templatesHref}?kind=${nextOrder.group}` as Route}
                label="See template"
                kind="outline"
                size="row"
              />
            ) : null}
          </Row>
        ) : null}
      </ul>
    </Card>
  )
}

/** What a flow sends: each kind of message once, with its count. */
function Sends({ channels }: { channels: FlowCard['channels'] }) {
  const kinds = (['email', 'text', null] as const)
    // Anything else counts together, as "other messages".
    .map((kind) =>
      channels.filter((c) =>
        kind ? c === kind : c !== 'email' && c !== 'text'
      )
    )
    .filter((same) => same.length)
  if (!kinds.length) return messageWords([])
  return kinds.map((same) => (
    <span
      key={same[0]}
      className="inline-flex items-center gap-[var(--space-2)] whitespace-nowrap"
    >
      <ChannelIcon channel={same[0]!} />
      {messageWords(same)}
    </span>
  ))
}

function FlowRow({
  flow,
  title,
  line
}: {
  flow: FlowCard
  title: string
  line?: string
}) {
  return (
    <Row
      title={title}
      line={line}
      status={flow.status}
      sends={<Sends channels={flow.channels} />}
    >
      <ButtonLink
        href={flowHref(flow.id)}
        label="See flow"
        kind="outline"
        size="row"
      />
    </Row>
  )
}

const missingWords = 'You’re missing this flow'

/** Stores often start these from a segment, which GROS cannot place. */
const oftenElsewhere: SlotView['key'][] = ['firstProduct', 'second', 'best']

/** A place on the journey with no flow yet. */
function EmptySlot({
  slot,
  complete,
  placedAll,
  gap,
  build
}: {
  slot: SlotView
  complete: boolean
  placedAll: boolean
  /** One of the flows every store needs, and no live one does its job. */
  gap: boolean
  build: { kind: FlowKind; request: string } | null
}) {
  const missing = slot.state === 'missing'
  const plan = templateFor(slot.key)
  const [beside] = slot.beside
  if (beside)
    return (
      <Row
        title={slot.name}
        line={slot.when}
        sends={`Your flow “${beside.name}” starts the same way`}
      >
        <ButtonLink
          href={flowHref(beside.id)}
          label="See flow"
          kind="outline"
          size="row"
        />
      </Row>
    )
  return (
    <Row
      title={slot.name}
      line={slot.when}
      sends={
        gap ? (
          <span className="text-[var(--ink)]">{missingWords}</span>
        ) : missing ? (
          'No signal yet'
        ) : slot.state === 'quiet' ? (
          'No recent signal'
        ) : !complete || (!placedAll && oftenElsewhere.includes(slot.key)) ? (
          'None found'
        ) : build ? (
          // What Build makes. Without Build nothing looks like a flow.
          <Sends channels={plan?.messages.map((m) => m.channel) ?? []} />
        ) : (
          'No flow yet'
        )
      }
    >
      {missing ? (
        <ButtonLink
          href={`${setupHref}?signal=${slot.signal}` as Route}
          label="Connect"
          kind="outline"
          size="row"
        />
      ) : build ? (
        <ActionButton
          action={buildFlow}
          label="Build"
          size="row"
          spokenLabel={`Build: ${slot.name}`}
          fields={build}
        />
      ) : plan ? (
        <ButtonLink
          href={`${templatesHref}?kind=${plan.group}` as Route}
          label="See template"
          kind="outline"
          size="row"
        />
      ) : null}
    </Row>
  )
}
