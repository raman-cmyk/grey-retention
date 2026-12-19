'use client'
import { useContext, useState } from 'react'
import { ArrowRight, Check, Search, X } from 'lucide-react'
import type { AudienceIntent } from '@/features/audiences/campaign-intent'
import { campaignIcon } from './chat-ui'
import { formatLabel } from './contracts'
import type { CampaignPageData } from './data'
import { designScore } from './design-model'
import { CampaignPreview } from './preview'
import { CampaignReplyContext } from './reply-context'
import {
  addDays,
  datePlan,
  findPlaybook,
  intensities,
  leadDays,
  mix,
  playbookCategories,
  playbooks,
  searchPlaybooks,
  touchpointsFor,
  type DatedTouchpoint,
  type Intensity,
  type Playbook,
  type PlaybookCategory
} from './playbooks'
import { sequenceBrief } from './sequence-brief'

type Filter = PlaybookCategory | 'popular' | 'all'
const filters: { id: Filter; name: string }[] = [
  { id: 'popular', name: 'Popular' },
  ...playbookCategories,
  { id: 'all', name: 'All' }
]

const dayLabel = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', {
    ...options,
    timeZone: 'UTC'
  })
const shortDate = (day: string) =>
  dayLabel(day, { weekday: 'short', day: 'numeric' })
const relative = (d: number) =>
  d === 0 ? 'Day 0' : d < 0 ? `Day −${-d}` : `Day +${d}`
const touchRange = (p: Playbook) => {
  const low = touchpointsFor(p, 'light').length
  const high = touchpointsFor(p, 'aggressive').length
  return low === high ? `${low} touchpoints` : `${low} to ${high} touchpoints`
}
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Search, category tabs and the grid of sequences. Scales to any length. */
export function PlaybookPicker({
  onPick,
  selected,
  label = 'Sequences',
  compact = false
}: {
  onPick: (playbook: Playbook) => void
  selected?: string
  label?: string
  compact?: boolean
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('popular')
  const [browse, setBrowse] = useState(!compact)
  const featured = [
    ['product-drop', 'Product drop'],
    ['restock', 'Restock'],
    ['sale-event', 'Sale'],
    ['win-back', 'We miss you']
  ] as const
  const results = searchPlaybooks(query, filter)
  if (!browse) {
    return (
      <div className="sequence-featured">
        <div className="sequence-featured-controls">
          <label className="sequence-search">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search sequences"
              placeholder="Search sequences"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <button
            className="campaign-shelf-link"
            type="button"
            onClick={() => setBrowse(true)}
          >
            See all <ArrowRight size={16} />
          </button>
        </div>
        {query.trim() && results.length === 0 ? (
          <p className="sequence-empty">No matching sequences.</p>
        ) : null}
        <div className="sequence-featured-grid" aria-label={label}>
          {(query.trim()
            ? results.map(({ id, name }) => [id, name] as const)
            : featured
          ).map(([id, title]) => {
            const playbook = findPlaybook(id)
            if (!playbook) return null
            return (
              <button
                key={id}
                type="button"
                className="campaign-sequence-tile"
                aria-pressed={id === selected}
                onClick={() => onPick(playbook)}
              >
                <strong>{title}</strong>
                <span className="campaign-sequence-track" aria-hidden="true">
                  {touchpointsFor(playbook, 'balanced').map((entry, index) => {
                    const Icon = campaignIcon[entry.channel]
                    return <Icon size={20} key={index} />
                  })}
                </span>
              </button>
            )
          })}
        </div>
      </div>
    )
  }
  return (
    <div className="sequence-picker">
      <div className="sequence-picker-controls">
        <label className="sequence-search">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            value={query}
            placeholder={`Search ${playbooks.length} sequences`}
            aria-label="Search sequences"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="sequence-tabs" role="group" aria-label="Sequence type">
          {filters.map((f) => (
            <button
              type="button"
              key={f.id}
              aria-pressed={!query && filter === f.id}
              onClick={() => {
                setQuery('')
                setFilter(f.id)
              }}
            >
              {f.name}
            </button>
          ))}
        </div>
      </div>
      {results.length ? (
        <ul className="sequence-grid" aria-label={label}>
          {results.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                aria-pressed={selected ? selected === p.id : undefined}
                onClick={() => onPick(p)}
              >
                <span className="sequence-card-title">
                  {p.name}
                  <ArrowRight size={18} aria-hidden="true" />
                </span>
                <span className="sequence-card-summary">{p.summary}</span>
                <span className="sequence-card-meta">{touchRange(p)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sequence-empty">
          No sequence matches “{query}”. Try another word, or plan one campaign
          with GROS.
        </p>
      )}
    </div>
  )
}

type Step = 'sequence' | 'intensity' | 'dates' | 'designs' | 'review'
export type SequenceSetupChoices = Pick<
  import('./setup-contract').SetupInput,
  | 'title'
  | 'date'
  | 'time'
  | 'brief'
  | 'playbook'
  | 'intensity'
  | 'references'
  | 'skipped'
>
const stepNames: Record<Step, string> = {
  sequence: 'Pick',
  intensity: 'Intensity',
  dates: 'Info',
  designs: 'Designs',
  review: 'Review'
}

export function SequencePlanner({
  purpose,
  date,
  today,
  references,
  holidays,
  audience,
  onSetup,
  onClose
}: {
  purpose?: string
  date: string
  today: string
  references: CampaignPageData['references']
  holidays: string[]
  audience?: AudienceIntent
  onSetup?: (choices: SequenceSetupChoices) => void
  onClose?: () => void
}) {
  const reply = useContext(CampaignReplyContext)
  const initial = findPlaybook(purpose)
  const [playbook, setPlaybook] = useState<Playbook>(initial ?? playbooks[0])
  const [step, setStep] = useState<Step>('sequence')
  const [intensity, setIntensity] = useState<Intensity>('balanced')
  const firstDate = (p: Playbook) => {
    const ready = addDays(today, leadDays(p))
    return date > ready ? date : ready
  }
  const [anchor, setAnchor] = useState(() => firstDate(initial ?? playbooks[0]))
  const [dateTouched, setDateTouched] = useState(false)
  const [picks, setPicks] = useState<Record<number, string | undefined>>({})
  const [active, setActive] = useState<number | null>(null)
  const [manualDesign, setManualDesign] = useState(false)
  const [time, setTime] = useState('10:00')
  const [product, setProduct] = useState('')
  const [launchBrief, setLaunchBrief] = useState('')

  const touchpoints = touchpointsFor(playbook, intensity)
  const plan = datePlan(touchpoints, anchor, today)
  const live = plan.filter((tp) => !tp.past && !tp.needsNonOpeners)
  const counts = mix(live)
  const designed = plan
    .map((tp, i) => ({ tp, i }))
    .filter(({ tp }) => tp.channel === 'email_design' && !tp.past)
  const appliedPicks = { ...picks }
  const used = new Set(Object.values(picks))
  for (const { i, tp } of designed) {
    if (appliedPicks[i]) continue
    const ranked = references
      .filter((r) => r.html)
      .map((r) => ({
        id: r.id,
        score: designScore(`${playbook.name} ${tp.title}`, r.subject ?? '', '')
      }))
      .sort((a, b) => b.score - a.score)
    const next = ranked.find((r) => !used.has(r.id)) ?? ranked[0]
    if (next) {
      appliedPicks[i] = next.id
      used.add(next.id)
    }
  }
  const pastCount = plan.filter((tp) => tp.past).length
  const hasDesigns = designed.length > 0
  const order: Step[] = [
    'sequence',
    'intensity',
    'dates',
    ...(hasDesigns ? (['designs'] as Step[]) : []),
    'review'
  ]
  const at = order.indexOf(step)
  const go = (s: Step) => {
    setStep(s)
    if (s === 'designs' && active === null && designed[0])
      setActive(designed[0].i)
  }
  const choosePlaybook = (p: Playbook) => {
    setPlaybook(p)
    setPicks({})
    setActive(null)
    if (!dateTouched) setAnchor(firstDate(p))
  }
  const referenceName = (id?: string) =>
    references.find((r) => r.id === id)?.subject

  function submit() {
    reply?.(
      `Help me plan a ${playbook.name} sequence for ${anchor}.`,
      [
        `Preferred send time: ${time} in the store’s timezone.`,
        product.trim() ? `Selected product: ${product.trim()}.` : '',
        launchBrief.trim() ? `Launch details: ${launchBrief.trim()}` : '',
        sequenceBrief({
          playbook,
          intensity,
          anchorDate: anchor,
          touchpoints: plan,
          references: appliedPicks,
          holidays,
          audience
        })
      ]
        .filter(Boolean)
        .join('\n')
    )
  }

  function saveSequence() {
    onSetup?.({
      title: playbook.name,
      date: anchor,
      time,
      brief: [product && `Product: ${product}`, launchBrief]
        .filter(Boolean)
        .join('\n'),
      playbook: playbook.id,
      intensity,
      references: Object.fromEntries(
        designed.flatMap(({ i }) =>
          appliedPicks[i] ? [[String(i), appliedPicks[i]!]] : []
        )
      ),
      skipped: plan.flatMap((tp, index) =>
        tp.past || tp.needsNonOpeners ? [index] : []
      )
    })
  }

  if (step === 'review')
    return (
      <SequenceReview
        counts={counts}
        messages={live}
        onBack={() => go(hasDesigns ? 'designs' : 'dates')}
        onClose={onClose}
        onConfirm={onSetup ? saveSequence : reply ? submit : undefined}
      />
    )
  return (
    <div className={`sequence-planner sequence-at-${step}`}>
      <header className="sequence-header">
        <nav className="sequence-steps" aria-label="Sequence steps">
          {order.slice(0, -1).map((s, i) => (
            <button
              type="button"
              key={s}
              aria-current={s === step ? 'step' : undefined}
              disabled={i > at}
              onClick={() => go(s)}
            >
              {i < at ? <Check size={14} aria-hidden="true" /> : null}
              {stepNames[s]}
            </button>
          ))}
        </nav>
        {onClose ? (
          <button
            type="button"
            className="campaign-icon-button"
            aria-label="Close campaign planner"
            onClick={onClose}
          >
            <X size={22} />
          </button>
        ) : null}
      </header>
      <div className="sequence-body">
        <section className="sequence-main" aria-label={stepNames[step]}>
          {step === 'sequence' ? (
            <>
              <h3 className="sequence-title">Pick a sequence</h3>
              <PlaybookPicker
                compact
                selected={playbook.id}
                onPick={choosePlaybook}
                label="Choose a sequence"
              />
              <label className="sequence-product">
                <span>Product</span>
                <input
                  value={product}
                  maxLength={120}
                  onChange={(e) => setProduct(e.target.value)}
                  placeholder="Enter a product"
                />
              </label>
            </>
          ) : null}

          {step === 'intensity' ? (
            <>
              <h3 className="sequence-title">How many messages?</h3>
              <p className="sequence-note">
                It’s the same launch either way. Pick how often your customers
                hear about it.
              </p>
              <div
                className="sequence-levels"
                role="radiogroup"
                aria-label="Intensity"
              >
                {intensities.map((level) => {
                  const list = touchpointsFor(playbook, level.id)
                  const c = mix(list)
                  return (
                    <button
                      type="button"
                      role="radio"
                      key={level.id}
                      aria-checked={intensity === level.id}
                      onClick={() => setIntensity(level.id)}
                    >
                      <span className="sequence-level-name">{level.name}</span>
                      <span className="sequence-level-mix">
                        {plural(list.length, 'message')} ·{' '}
                        {plural(c.email_design + c.email_text, 'email')},{' '}
                        {c.sms} SMS
                      </span>
                      <span className="sequence-level-note">{level.note}</span>
                    </button>
                  )
                })}
              </div>
            </>
          ) : null}

          {step === 'dates' ? (
            <>
              <h3 className="sequence-title">Tell GROS about the launch</h3>
              <p className="sequence-note">
                Answer in your own words. Everything GROS locks in shows on the
                right.
              </p>
              <div className="sequence-info-bubble">
                A few quick things so all {live.length} messages get it right.
                When does the launch start, and what should customers know?
              </div>
              <div className="sequence-info-date">
                <label>
                  <span>{playbook.anchor}</span>
                  <input
                    className="campaign-input"
                    type="date"
                    value={anchor}
                    min={today}
                    onChange={(e) => {
                      if (e.target.value) {
                        setAnchor(e.target.value)
                        setDateTouched(true)
                      }
                    }}
                  />
                </label>
                <label>
                  <span>Time</span>
                  <input
                    className="campaign-input"
                    type="time"
                    value={time}
                    onChange={(e) => {
                      if (e.target.value) setTime(e.target.value)
                    }}
                  />
                </label>
              </div>
              <label className="sequence-info-brief">
                <span>Launch details</span>
                <textarea
                  className="campaign-input"
                  rows={4}
                  maxLength={1250}
                  value={launchBrief}
                  onChange={(e) => setLaunchBrief(e.target.value)}
                  placeholder="Price, offer, audience or story…"
                />
              </label>
              {pastCount ? (
                <p className="sequence-warning" role="status">
                  {plural(pastCount, 'touchpoint')} would land before today and
                  will be skipped. Pick a later date to keep{' '}
                  {pastCount === 1 ? 'it' : 'them'}.
                </p>
              ) : null}
            </>
          ) : null}

          {step === 'designs' ? (
            <>
              <h3 className="sequence-title">Steal a design</h3>
              <p className="sequence-note">
                Pick the designs yourself, or let GROS pick them.
              </p>
              <div
                className="campaign-view-toggle sequence-design-toggle"
                role="group"
                aria-label="Who picks the designs"
              >
                <button
                  type="button"
                  aria-pressed={!manualDesign}
                  onClick={() => {
                    setManualDesign(false)
                    setPicks({})
                  }}
                >
                  GROS picks for me
                </button>
                <button
                  type="button"
                  aria-pressed={manualDesign}
                  onClick={() => setManualDesign(true)}
                >
                  I’ll pick
                </button>
              </div>
              {manualDesign ? (
                <>
                  <ul className="sequence-design-rows">
                    {designed.map(({ tp, i }) => (
                      <li key={i}>
                        <button
                          type="button"
                          aria-pressed={active === i}
                          onClick={() => setActive(i)}
                        >
                          <span>
                            <strong>{tp.title}</strong>
                            <span>
                              {shortDate(tp.date)} · {relative(tp.day)}
                            </span>
                          </span>
                          <span className="sequence-design-choice">
                            {picks[i]
                              ? referenceName(picks[i])
                              : referenceName(appliedPicks[i])
                                ? `GROS pick · ${referenceName(appliedPicks[i])}`
                                : 'Build from your brand'}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {active !== null ? (
                    references.length ? (
                      <>
                        <div className="sequence-design-actions">
                          <button
                            type="button"
                            className="campaign-text-button"
                            onClick={() =>
                              setPicks((p) => ({ ...p, [active]: undefined }))
                            }
                          >
                            Let GROS pick
                          </button>
                          {picks[active] && designed.length > 1 ? (
                            <button
                              type="button"
                              className="campaign-text-button"
                              onClick={() =>
                                setPicks(
                                  Object.fromEntries(
                                    designed.map(({ i }) => [i, picks[active]])
                                  )
                                )
                              }
                            >
                              Use for every designed email
                            </button>
                          ) : null}
                        </div>
                        <div
                          className="campaign-reference-grid"
                          aria-label={`Design for ${plan[active]?.title ?? 'email'}`}
                        >
                          {references.map((r) => (
                            <button
                              type="button"
                              key={r.id}
                              className={
                                picks[active] === r.id ? 'is-selected' : ''
                              }
                              aria-pressed={picks[active] === r.id}
                              onClick={() =>
                                setPicks((p) => ({ ...p, [active]: r.id }))
                              }
                            >
                              <CampaignPreview
                                title={r.subject}
                                channel="email_design"
                                html={r.html}
                                text={null}
                              />
                              <span>{r.subject}</span>
                            </button>
                          ))}
                        </div>
                      </>
                    ) : (
                      <p className="sequence-note">
                        No followed-brand designs yet. GROS will design these
                        from your brand.
                      </p>
                    )
                  ) : null}
                </>
              ) : (
                <div className="sequence-auto-design">
                  <h4>GROS picks a design for each email</h4>
                  <ul>
                    <li>From the followed brands in your niche</li>
                    <li>
                      A different look for each email where your library allows
                      it
                    </li>
                    <li>Your colors, your products, your voice</li>
                  </ul>
                  <p>You can still swap any design from the calendar.</p>
                </div>
              )}
            </>
          ) : null}
        </section>

        <aside className="sequence-summary" aria-label="Your sequence">
          <h3>{step === 'dates' ? 'Locked in' : 'Your launch'}</h3>
          <p>
            <strong>
              {product ? `${product} · ` : ''}
              {playbook.name}
            </strong>
          </p>
          <p>
            {intensities.find((l) => l.id === intensity)?.name} ·{' '}
            {plural(live.length, 'message')}
          </p>
          {step === 'dates' ? (
            <dl className="sequence-locked">
              <div>
                <dt>Product</dt>
                <dd>{product || 'Choose during setup'}</dd>
              </div>
              <div>
                <dt>Launch</dt>
                <dd>
                  {dayLabel(anchor, {
                    weekday: 'short',
                    month: 'short',
                    day: 'numeric'
                  })}{' '}
                  · {time}
                </dd>
              </div>
              {audience?.name ? (
                <div>
                  <dt>Who</dt>
                  <dd>{audience.name}</dd>
                </div>
              ) : null}
              {launchBrief ? (
                <div>
                  <dt>Details</dt>
                  <dd>{launchBrief}</dd>
                </div>
              ) : null}
            </dl>
          ) : (
            <ol>
              {plan.map((tp, i) => {
                const Icon = campaignIcon[tp.channel]
                return (
                  <li
                    key={i}
                    className={`${tp.day === 0 ? 'is-anchor' : ''} ${tp.past ? 'is-past' : ''}`}
                  >
                    <span className="sequence-when">
                      <strong>
                        {step === 'sequence' || step === 'intensity'
                          ? tp.day === 0
                            ? playbook.anchor
                            : `${plural(Math.abs(tp.day), 'day')} ${tp.day < 0 ? 'before' : 'after'}`
                          : shortDate(tp.date)}
                      </strong>
                    </span>
                    <span className={`sequence-icon icon-${tp.channel}`}>
                      <Icon size={16} aria-hidden="true" />
                    </span>
                    <span className="sequence-what">
                      <strong>{tp.title}</strong>
                      <span>
                        {tp.past
                          ? 'Skipped · date has passed'
                          : formatLabel[tp.channel]}
                      </span>
                    </span>
                  </li>
                )
              })}
            </ol>
          )}
        </aside>
      </div>
      <footer className="sequence-footer">
        {step === 'dates' ? (
          <span>Review the campaign details before creating drafts.</span>
        ) : null}
        <button
          type="button"
          className="campaign-button"
          disabled={step === 'dates' && !live.length}
          onClick={() => go(order[at + 1]!)}
        >
          Next
        </button>
      </footer>
    </div>
  )
}

function SequenceReview({
  counts,
  messages,
  onBack,
  onClose,
  onConfirm
}: {
  counts: ReturnType<typeof mix>
  messages: DatedTouchpoint[]
  onBack: () => void
  onClose?: () => void
  onConfirm?: () => void
}) {
  const scheduled = new Map<string, DatedTouchpoint[]>()
  for (const message of messages) {
    const day = scheduled.get(message.date) ?? []
    day.push(message)
    scheduled.set(message.date, day)
  }
  const dates = [...scheduled.keys()]
  const first = dates[0]
  const last = dates.at(-1)
  const days: string[] = []
  if (first && last) {
    for (let day = first; day <= last; day = addDays(day, 1)) days.push(day)
  }
  const summary = [
    counts.email_design ? `${counts.email_design} designed` : '',
    counts.sms ? `${counts.sms} SMS` : '',
    counts.email_text ? `${counts.email_text} text` : ''
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <section
      className="sequence-launch-review"
      aria-labelledby="sequence-launch-title"
    >
      <header className="campaign-dialog-header">
        <h3 id="sequence-launch-title">Set up the launch</h3>
        {onClose ? (
          <button
            className="campaign-icon-button"
            type="button"
            aria-label="Close campaign planner"
            onClick={onClose}
          >
            <X size={22} aria-hidden="true" />
          </button>
        ) : null}
      </header>
      <p className="sequence-launch-count">
        <strong>{plural(messages.length, 'message')}</strong>
        {summary ? <span>{summary}</span> : null}
      </p>
      <ol
        className="sequence-launch-days"
        aria-label="Sequence calendar"
        tabIndex={0}
      >
        {days.map((day) => (
          <li key={day}>
            <time dateTime={day}>
              {dayLabel(day, { weekday: 'short' })}{' '}
              <strong>{Number(day.slice(-2))}</strong>
            </time>
            {scheduled.get(day)?.map((message) => (
              <span key={message.title} className="sequence-launch-message">
                {message.title}
                <small>{formatLabel[message.channel]}</small>
              </span>
            ))}
          </li>
        ))}
      </ol>
      <p>
        Review the dates and messages before setting up your campaign drafts.
      </p>
      <footer>
        <button type="button" className="campaign-text-button" onClick={onBack}>
          Back
        </button>
        <button
          type="button"
          className="campaign-button"
          onClick={onConfirm}
          disabled={!messages.length || !onConfirm}
        >
          Set it up
        </button>
      </footer>
    </section>
  )
}
