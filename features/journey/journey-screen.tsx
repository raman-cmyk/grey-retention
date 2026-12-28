import type { Route } from 'next'
import { MessageCircle } from 'lucide-react'
import { ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { cn } from '@/lib/utils'
import { buildFlow } from './actions'
import type { BuiltFlow } from './built'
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
  FlowStatus,
  messageWords,
  setupHref,
  templatesHref
} from './parts'
import type { JourneyRead } from './read'
import { recipes, type FlowKind } from './recipes'
import { templateFor } from './templates'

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

export function JourneyScreen({
  journey,
  stage,
  building = { flows: [], request: null }
}: {
  journey: JourneyRead
  stage: unknown
  building?: Building
}) {
  const { stages } = journey
  const open =
    stages.find((s) => s.key === stage) ??
    stages.find((s) => s.key === 'left') ??
    stages[0]!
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
              className={cn(styles.part, 'type-heading')}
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
                  {s.slots.length ? (
                    <span aria-hidden>{s.live}</span>
                  ) : (
                    <MessageCircle aria-hidden size={24} strokeWidth={2} />
                  )}
                </span>
                <span className="type-body-strong">{s.name}</span>
                <span className="type-caption text-[var(--stone)]">
                  {!s.slots.length
                    ? 'Popups'
                    : journey.complete
                      ? `${s.live} of ${s.slots.length} live`
                      : `${s.live} live found`}
                </span>
              </Link>
            ))}
          </nav>
          <div className={styles.now}>
            {open.slots.length ? (
              <p className="type-number-xl">
                {journey.complete
                  ? `${open.live} of ${open.slots.length}`
                  : open.live}
              </p>
            ) : null}
            <p className="type-heading mt-[var(--space-3)]">
              {!open.slots.length
                ? open.name
                : journey.complete
                  ? `flows live for ${open.name.toLowerCase()}`
                  : `live found for ${open.name.toLowerCase()}`}
            </p>
            <p className="type-body text-[var(--stone)]">{open.who}</p>
          </div>
        </div>
      </Card>
      <Stage stage={open} complete={journey.complete} building={building} />
      {journey.other.length || journey.unread.length ? (
        <Card>
          <h2 className="type-number-md">Other flows in Klaviyo</h2>
          <ul className="gros-rows mt-[var(--space-5)] flex flex-col">
            {journey.other.map((f) => (
              <FlowRow key={f.id} flow={f} title={f.name} />
            ))}
            {journey.unread.map((f) => (
              <Row key={f.id} title={f.name} line="Not checked yet">
                <ButtonLink
                  href={flowHref(f.id)}
                  label="See flow"
                  kind="outline"
                  size="row"
                />
              </Row>
            ))}
          </ul>
        </Card>
      ) : null}
      {!journey.complete ? (
        <p className="type-caption text-[var(--stone)]">
          GROS has not read all of your flows yet, so some may be missing here
        </p>
      ) : null}
    </>
  )
}

function Stage({
  stage,
  complete,
  building
}: {
  stage: StageView
  complete: boolean
  building: Building
}) {
  // One kind of template fits the whole stage: open the page on it.
  const groups = new Set(
    stage.slots.flatMap((slot) => templateFor(slot.key)?.group ?? [])
  )
  const [group] = groups
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-[var(--space-3)]">
        <h2 className="type-number-md">
          {stage.slots.length
            ? `Flows for ${stage.name.toLowerCase()}`
            : stage.name}
        </h2>
        {stage.slots.length ? (
          <ButtonLink
            href={
              groups.size === 1
                ? (`${templatesHref}?kind=${group}` as Route)
                : templatesHref
            }
            label="Browse templates"
            kind="outline"
          />
        ) : null}
      </div>
      {stage.slots.length ? (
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
                  line={`Yours in Klaviyo: “${f.name}”`}
                />
              )),
              ...built.map((f) => (
                <Row
                  key={f.id}
                  title={slot.name}
                  sends={<Sends channels={f.emails.map(() => 'email')} />}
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
                      build={
                        kind && complete && building.request
                          ? { kind, request: building.request }
                          : null
                      }
                    />
                  ])
            ]
          })}
        </ul>
      ) : (
        <div className="mt-[var(--space-5)] flex flex-wrap items-center justify-between gap-[var(--space-4)]">
          <p className="type-body">
            A popup turns visitors into people you can write to
          </p>
          <ButtonLink href="/popups" label="See popups" size="row" />
        </div>
      )}
    </Card>
  )
}

/** One flow: what it is, what it sends, and the one thing to do. */
function Row({
  title,
  line,
  on = false,
  mark,
  sends,
  children
}: {
  title: string
  line?: string
  on?: boolean
  mark?: React.ReactNode
  sends?: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <li
      className={cn(styles.row, on ? 'bg-[var(--lime)]' : 'bg-[var(--mist)]')}
    >
      <div>
        <p className="type-body-strong flex flex-wrap items-center gap-[var(--space-3)] break-words">
          {title}
          {mark}
        </p>
        {line ? (
          <p
            className={cn(
              'type-caption mt-0.5 break-words',
              on ? 'text-[var(--forest)]' : 'text-[var(--stone)]'
            )}
          >
            {line}
          </p>
        ) : null}
      </div>
      <div
        className={cn(
          'type-caption flex flex-wrap items-center gap-[var(--space-3)]',
          on ? 'text-[var(--forest)]' : 'text-[var(--stone)]'
        )}
      >
        {sends}
      </div>
      <div className={styles.rowEnd}>{children}</div>
    </li>
  )
}

/** A longer flow shows its first messages; the words count them all. */
const shownMarks = 8
/** What a flow sends: a mark for each message, and the count in words. */
function Sends({
  channels,
  words = messageWords(channels)
}: {
  channels: FlowCard['channels']
  words?: string
}) {
  return (
    <>
      {channels.length ? (
        <span aria-hidden className="flex flex-wrap gap-[5px]">
          {channels.slice(0, shownMarks).map((channel, i) => (
            <span
              key={i}
              className={cn(
                styles.mark,
                channel === 'email'
                  ? 'rounded-[10px]'
                  : 'rounded-[var(--radius-pill)]'
              )}
            >
              <ChannelIcon channel={channel} />
            </span>
          ))}
        </span>
      ) : null}
      {words}
    </>
  )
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
      on={flow.status === 'live'}
      mark={<FlowStatus status={flow.status} />}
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

/** A place on the journey with no flow yet. */
function EmptySlot({
  slot,
  complete,
  build
}: {
  slot: SlotView
  complete: boolean
  build: { kind: FlowKind; request: string } | null
}) {
  const missing = slot.state === 'missing'
  const plan = templateFor(slot.key)
  const channels = plan?.messages.map((m) => m.channel) ?? []
  return (
    <Row
      title={slot.name}
      line={slot.when}
      sends={
        missing ? (
          <Sends channels={channels} words="No signal yet" />
        ) : slot.state === 'quiet' ? (
          <Sends channels={channels} words="No recent signal" />
        ) : !complete ? (
          'None found'
        ) : plan ? (
          <Sends channels={channels} />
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
      ) : plan && !plan.kind ? (
        <span className="type-caption text-[var(--stone)]">Not ready yet</span>
      ) : null}
    </Row>
  )
}
