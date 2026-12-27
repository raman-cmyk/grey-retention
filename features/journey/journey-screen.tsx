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
import type { FlowCard, SlotView, StageView } from './map'
import styles from './journey.module.css'
import { ChannelIcon, FlowStatus, setupHref } from './parts'
import type { JourneyRead } from './read'
import { recipes, type FlowKind } from './recipes'

const stageHref = (key: string) => `/journey?stage=${key}` as Route
const flowHref = (id: string) => `/journey/${id}` as Route

/** Where a stage sits on the arch, in percent and pixels. */
const spot = (i: number, count: number) => {
  const x = count === 1 ? 0.5 : i / (count - 1)
  return { left: `${8 + x * 84}%`, top: Math.round(110 * (2 * x - 1) ** 2) }
}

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
  return (
    <>
      <Card label="Customer journey">
        <nav aria-label="Customer journey" className={styles.arch}>
          <svg
            aria-hidden
            className={styles.curve}
            viewBox="0 0 100 250"
            preserveAspectRatio="none"
          >
            <path
              d="M8 140 Q50 -80 92 140"
              fill="none"
              stroke="var(--line)"
              strokeWidth="8"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {stages.map((s, i) => (
            <Link
              key={s.key}
              href={stageHref(s.key)}
              scroll={false}
              aria-current={s === open ? 'true' : undefined}
              className={styles.stage}
              style={spot(i, stages.length)}
            >
              <span className={cn(styles.dot, 'type-heading')}>
                {s.slots.length ? (
                  <span aria-hidden>{s.live}</span>
                ) : (
                  <MessageCircle aria-hidden size={22} strokeWidth={2} />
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
      </Card>
      <Stage stage={open} complete={journey.complete} building={building} />
      {journey.other.length || journey.unread.length ? (
        <Card>
          <h2 className="type-heading">Other flows in Klaviyo</h2>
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
  return (
    <Card>
      <h2 className="type-heading">{stage.name}</h2>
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

function Row({
  title,
  line,
  on = false,
  mark,
  children
}: {
  title: string
  line?: string
  on?: boolean
  mark?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <li
      className={cn(
        'flex flex-wrap items-center justify-between gap-[var(--space-4)] rounded-[var(--radius-md)] px-[var(--space-5)] py-[var(--space-3)]',
        on ? 'bg-[var(--lime)]' : 'bg-[var(--mist)]'
      )}
    >
      <div className="min-w-[200px] flex-1">
        <p className="type-body-strong flex flex-wrap items-center gap-[var(--space-3)] break-words">
          {title}
          {mark}
        </p>
        {line ? (
          <p
            className={cn(
              'type-caption break-words',
              on ? 'text-[var(--forest)]' : 'text-[var(--stone)]'
            )}
          >
            {line}
          </p>
        ) : null}
      </div>
      {children}
    </li>
  )
}

/** What a flow sends, in words for a screen reader and icons for the eye. */
function Sends({ flow }: { flow: FlowCard }) {
  const count = (
    test: (c: FlowCard['channels'][number]) => boolean,
    word: string
  ) => {
    const n = flow.channels.filter(test).length
    return n ? [`${n} ${word}${n === 1 ? '' : 's'}`] : []
  }
  const words = [
    ...count((c) => c === 'email', 'email'),
    ...count((c) => c === 'text', 'text'),
    ...count((c) => c !== 'email' && c !== 'text', 'other message')
  ]
  return (
    <span className="type-caption flex items-center gap-[var(--space-2)]">
      {[...new Set(flow.channels)].map((c) => (
        <ChannelIcon key={c} channel={c} />
      ))}
      {words.join(', ') || 'No messages'}
    </span>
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
    >
      <Sends flow={flow} />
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
  return (
    <Row title={slot.name} line={slot.when}>
      <span className="type-caption text-[var(--stone)]">
        {missing
          ? 'No signal yet'
          : slot.state === 'quiet'
            ? 'No recent signal'
            : complete
              ? 'No flow yet'
              : 'None found'}
      </span>
      {missing ? (
        <ButtonLink
          href={setupHref}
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
      ) : null}
    </Row>
  )
}
