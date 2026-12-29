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
import { builtLine } from './built-screen'
import { builtHref } from './message-link'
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
import type { FlowLook } from './pack-store'
import { slotIcons } from './slot-icons'
import { TemplateStrip } from './templates-screen'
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
  /** Said where Build is not offered: who can build, or that it is off. */
  why?: string
}
const plainLook: FlowLook = { pack: null, emails: [] }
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
  look = plainLook,
  people = null,
  counting = false,
  crossSell = null
}: {
  journey: JourneyRead
  stage: unknown
  /** FLOW-110: the popups on the store's website; null when not read. */
  popups?: SitePopups | null
  building?: Building
  /** FLOW-LOOK-001: the look of the flows that are not built yet. */
  look?: FlowLook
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
          look={look}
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
  crossSell,
  look
}: {
  stage: StageView
  complete: boolean
  placedAll: boolean
  building: Building
  missing: ReadonlySet<SlotView['key']>
  crossSell: CrossSell | null
  look: FlowLook
}) {
  const nextOrder = templateFor('again')
  // One kind of template fits the whole stage: open the page on it.
  const groups = new Set(
    stage.slots.flatMap((slot) => templateFor(slot.key)?.group ?? [])
  )
  const [group] = groups
  const rows: React.ReactNode[] = []
  const empty: { slot: SlotView; kind: FlowKind | undefined }[] = []
  for (const slot of stage.slots) {
    const kind = kindOf(slot)
    const built = building.flows.filter((f) => f.kind === kind)
    // A flow GROS saved in Klaviyo shows once, as the one GROS built.
    const saved = new Set(built.map((f) => f.save?.klaviyoFlow))
    const theirs = slot.flows.filter((f) => !saved.has(f.id))
    const [beside] = slot.beside
    rows.push(
      ...theirs.map((f) => (
        <Row
          key={f.id}
          icon={slotIcons[slot.key]}
          title={slot.name}
          line={
            // It is there, but it sends nothing until it is on.
            missing.has(slot.key)
              ? `${missingWords} until “${f.name}” is live`
              : f.name
          }
          status={f.status}
          sends={<Sends channels={f.channels} />}
        >
          <ButtonLink
            href={flowHref(f.id)}
            label="See flow"
            kind="outline"
            size="row"
          />
        </Row>
      )),
      ...built.map((f) => {
        const now = slot.flows.find((k) => k.id === f.save?.klaviyoFlow)
        return (
          <Row
            key={f.id}
            icon={slotIcons[slot.key]}
            title={slot.name}
            status={now?.status}
            sends={<Sends channels={builtChannels(f)} />}
            // Its status is Klaviyo's, read just now; gone only when every
            // flow was read and it is not among them.
            line={builtLine(f, now ?? (complete ? null : undefined))}
          >
            <ButtonLink
              href={builtHref(f.id)}
              label="Open"
              kind="outline"
              size="row"
            />
          </Row>
        )
      })
    )
    if (theirs.length || built.length) continue
    if (beside)
      rows.push(
        <Row
          key={slot.key}
          icon={slotIcons[slot.key]}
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
    else empty.push({ slot, kind })
  }
  if (crossSell)
    rows.push(
      <Row
        key="cross-sell"
        icon={slotIcons.again}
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
    )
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
      {rows.length ? (
        <ul className="gros-rows mt-[var(--space-5)] flex flex-col">{rows}</ul>
      ) : null}
      {empty.length ? (
        <section
          aria-labelledby="not-built"
          className={
            rows.length ? 'mt-[var(--space-8)]' : 'mt-[var(--space-6)]'
          }
        >
          <h3 id="not-built" className="type-heading">
            {complete ? 'Not built yet' : 'Not found yet'}
          </h3>
          <ul className={cn(styles.cards, 'mt-[var(--space-5)]')}>
            {empty.map(({ slot, kind }) => (
              <EmptySlot
                key={slot.key}
                slot={slot}
                gap={missing.has(slot.key)}
                look={look}
                complete={complete}
                placedAll={placedAll}
                build={
                  kind && complete && building.request
                    ? { kind, request: building.request }
                    : null
                }
                why={building.why}
              />
            ))}
          </ul>
        </section>
      ) : null}
    </Card>
  )
}

/** A longer flow shows its first messages; the words count them all. */
const shownMarks = 7
/** What a flow sends: a mark for each message, and the count in words. */
function Sends({ channels }: { channels: FlowCard['channels'] }) {
  return (
    <>
      {channels.length ? (
        <span aria-hidden className={cn(styles.sequence, 'mb-1.5')}>
          {channels.slice(0, shownMarks).map((channel, i) => (
            <span key={i}>
              <ChannelIcon channel={channel} />
            </span>
          ))}
        </span>
      ) : null}
      {messageWords(channels)}
    </>
  )
}

const missingWords = 'You’re missing this flow'

/** Stores often start these from a segment, which GROS cannot place. */
const oftenElsewhere: SlotView['key'][] = ['firstProduct', 'second', 'best']

/** A place with no flow: the messages GROS would make, and Build it. */
function EmptySlot({
  slot,
  look,
  complete,
  placedAll,
  gap,
  build,
  why
}: {
  slot: SlotView
  look: FlowLook
  complete: boolean
  placedAll: boolean
  /** One of the flows every store needs, and no live one does its job. */
  gap: boolean
  build: { kind: FlowKind; request: string } | null
  why?: string
}) {
  const missing = slot.state === 'missing'
  const plan = templateFor(slot.key)
  const note = missing
    ? 'Your store does not send this to Klaviyo yet'
    : gap
      ? missingWords
      : slot.state === 'quiet'
        ? 'Klaviyo has not seen this lately'
        : complete && !placedAll && oftenElsewhere.includes(slot.key)
          ? 'You may already have this one'
          : null
  return (
    <li className={styles.unbuilt}>
      {plan ? <TemplateStrip template={plan} {...look} /> : null}
      <div className={styles.unbuiltEnd}>
        <div className="min-w-0">
          <h4 className="type-body-strong">{slot.name}</h4>
          <p className="type-caption mt-0.5 text-[var(--stone)]">{slot.when}</p>
          {note ? (
            <p className="type-caption mt-0.5 text-[var(--ink)]">{note}</p>
          ) : null}
        </div>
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
            label="Build it"
            size="row"
            spokenLabel={`Build it: ${slot.name}`}
            fields={build}
          />
        ) : complete && why ? (
          <p className="type-caption text-right text-[var(--stone)]">{why}</p>
        ) : null}
      </div>
    </li>
  )
}
