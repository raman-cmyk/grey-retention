'use client'
import { useContext, useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Search } from 'lucide-react'
import type { AudienceIntent } from '@/features/audiences/campaign-intent'
import { campaignIcon } from './chat-ui'
import { formatLabel } from './contracts'
import { CampaignPreview } from './preview'
import { CampaignReplyContext } from './reply-context'
import {
  addDays,
  brandStyles,
  datePlan,
  emailTypeOf,
  findPlaybook,
  hasVariant,
  intensities,
  leadDays,
  mix,
  playbookCategories,
  playbooks,
  searchPlaybooks,
  touchpointsFor,
  type BrandStyle,
  type Intensity,
  type Playbook,
  type PlaybookCategory
} from './playbooks'
import { sequenceBrief } from './sequence-brief'
import {
  designPicks,
  type SequenceDesign,
  type SequenceDesignResult
} from './sequence-design-match'
import { sequenceDesigns } from './sequence-designs'
import type { StoreKind } from './store-kind'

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
const touchRange = (p: Playbook, style: BrandStyle) => {
  const low = touchpointsFor(p, 'light', style).length
  const high = touchpointsFor(p, 'aggressive', style).length
  return low === high ? `${low} touchpoints` : `${low} to ${high} touchpoints`
}
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Search, category tabs and the grid of sequences. Scales to any length. */
export function PlaybookPicker({
  onPick,
  selected,
  style = 'general',
  label = 'Sequences'
}: {
  onPick: (playbook: Playbook) => void
  selected?: string
  style?: BrandStyle
  label?: string
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('popular')
  const results = searchPlaybooks(query, filter)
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
                <span className="sequence-card-meta">
                  {touchRange(p, style)}
                </span>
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
const stepNames: Record<Step, string> = {
  sequence: 'Sequence',
  intensity: 'Intensity',
  dates: 'Dates',
  designs: 'Designs',
  review: 'Review'
}

export function SequencePlanner({
  purpose,
  date,
  today,
  store,
  holidays,
  audience
}: {
  purpose?: string
  date: string
  today: string
  store: StoreKind
  holidays: string[]
  audience?: AudienceIntent
}) {
  const reply = useContext(CampaignReplyContext)
  const initial = findPlaybook(purpose)
  const [playbook, setPlaybook] = useState<Playbook>(initial ?? playbooks[0])
  const [step, setStep] = useState<Step>(initial ? 'intensity' : 'sequence')
  const [intensity, setIntensity] = useState<Intensity>('balanced')
  const [style, setStyle] = useState<BrandStyle>(store.style)
  const firstDate = (p: Playbook, s: BrandStyle = style) => {
    const ready = addDays(today, leadDays(p, s))
    return date > ready ? date : ready
  }
  const [anchor, setAnchor] = useState(() =>
    firstDate(initial ?? playbooks[0], store.style)
  )
  const [dateTouched, setDateTouched] = useState(false)
  const [sent, setSent] = useState(false)
  const [picks, setPicks] = useState<Record<string, string | undefined>>({})
  const [results, setResults] = useState<Record<string, SequenceDesignResult>>(
    {}
  )

  const touchpoints = touchpointsFor(playbook, intensity, style)
  const plan = datePlan(touchpoints, anchor, today)
  const live = plan.filter((tp) => !tp.past)
  const counts = mix(live)
  const designed = plan
    .map((tp, i) => ({ tp, i }))
    .filter(({ tp }) => tp.channel === 'email_design' && !tp.past)
  const hasDesigns = designed.length > 0
  const order: Step[] = [
    'sequence',
    'intensity',
    'dates',
    ...(hasDesigns ? (['designs'] as Step[]) : []),
    'review'
  ]
  const at = order.indexOf(step)
  const go = (s: Step) => setStep(s)
  const choosePlaybook = (p: Playbook) => {
    setPlaybook(p)
    setPicks({})
    if (!dateTouched) setAnchor(firstDate(p))
    setStep('intensity')
  }
  const chooseStyle = (s: BrandStyle) => {
    setStyle(s)
    setPicks({})
    if (!dateTouched) setAnchor(firstDate(playbook, s))
  }
  // The library's designs for this sequence, read once it reaches Designs.
  const designKey = `${playbook.id}:${style}`
  const wanted = step === 'designs' ? designKey : null
  useEffect(() => {
    if (!wanted || results[wanted]) return
    let live = true
    const [id, kind] = wanted.split(':')
    sequenceDesigns({ id, style: kind })
      .catch(() => ({
        items: [],
        error: 'Could not read your library designs. GROS will pick them.'
      }))
      .then((r) => {
        if (live) setResults((all) => ({ ...all, [wanted]: r }))
      })
    return () => {
      live = false
    }
  }, [wanted, results])
  const designs = results[designKey]
  const library: SequenceDesign[] = designs?.items ?? []
  // Each designed email gets its own best matches where the library allows.
  const used = new Set<string>()
  const choices = designed.map(({ tp, i }) => {
    const options = designPicks(
      library,
      playbook,
      emailTypeOf(tp, playbook),
      store.industry,
      used
    )
    options.forEach((o) => used.add(o.id))
    const key = `${tp.day}:${tp.title}`
    // A pick counts only while it is still one of this email's choices.
    const pick = options.some((o) => o.id === picks[key])
      ? picks[key]
      : undefined
    return { tp, i, key, options, pick }
  })
  const chosen: Record<number, string | undefined> = Object.fromEntries(
    choices.map((c) => [c.i, c.pick])
  )
  const first = plan[0]?.day ?? 0
  const last = plan.at(-1)?.day ?? 0
  const strip = Array.from({ length: last - first + 1 }, (_, n) => {
    const day = first + n
    const dayDate = addDays(anchor, day)
    return {
      day,
      date: dayDate,
      past: dayDate < today,
      sends: plan.filter((tp) => tp.day === day)
    }
  })
  const styleName = brandStyles.find((b) => b.id === style)?.name ?? ''
  const seasonal = Boolean(playbook.match.seasons?.length)

  function submit() {
    setSent(true)
    reply?.(
      sequenceBrief({
        playbook,
        intensity,
        anchorDate: anchor,
        touchpoints: plan,
        references: chosen,
        style: hasVariant(playbook, style) ? styleName : undefined,
        holidays,
        audience
      })
    )
  }

  return (
    <div className="sequence-planner">
      <nav className="sequence-steps" aria-label="Sequence steps">
        {order.map((s, i) => (
          <button
            type="button"
            key={s}
            aria-current={s === step ? 'step' : undefined}
            disabled={i > at}
            onClick={() => go(s)}
          >
            <span aria-hidden="true">
              {i < at ? <Check size={14} /> : i + 1}
            </span>
            {stepNames[s]}
          </button>
        ))}
      </nav>
      <div className="sequence-body">
        <section className="sequence-main" aria-label={stepNames[step]}>
          {step === 'sequence' ? (
            <>
              <h3 className="sequence-title">What are you launching?</h3>
              <PlaybookPicker
                selected={playbook.id}
                style={style}
                onPick={choosePlaybook}
                label="Choose a sequence"
              />
            </>
          ) : null}

          {step === 'intensity' ? (
            <>
              <h3 className="sequence-title">How hard should it push?</h3>
              <p className="sequence-note">
                More touchpoints sell more and cost more unsubscribes.
              </p>
              <label className="sequence-style">
                <span>Store type</span>
                <select
                  className="campaign-input"
                  value={style}
                  onChange={(e) => chooseStyle(e.target.value as BrandStyle)}
                >
                  {brandStyles.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <small>
                  {hasVariant(playbook, style)
                    ? `Built the way ${styleName.toLowerCase()} brands run a ${playbook.name.toLowerCase()}.`
                    : 'The standard version. It works for any store.'}
                </small>
              </label>
              <div
                className="sequence-levels"
                role="radiogroup"
                aria-label="Intensity"
              >
                {intensities.map((level) => {
                  const list = touchpointsFor(playbook, level.id, style)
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
                      <span className="sequence-level-count">
                        {list.length}
                      </span>
                      <span className="sequence-level-mix">
                        {plural(c.email_design + c.email_text, 'email')} ·{' '}
                        {c.sms} SMS
                      </span>
                      <span className="sequence-dots" aria-hidden="true">
                        {list.map((tp, i) => (
                          <i key={i} className={`dot-${tp.channel}`} />
                        ))}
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
              <h3 className="sequence-title">Pick the date</h3>
              <p className="sequence-note">
                Everything else is placed around this day.
              </p>
              <label className="sequence-date">
                <span>{playbook.anchor}</span>
                <input
                  className="campaign-input"
                  type="date"
                  value={anchor}
                  min={today}
                  required
                  onChange={(e) => {
                    if (!e.target.value) return
                    setAnchor(e.target.value)
                    setDateTouched(true)
                  }}
                />
              </label>
              <div className="sequence-strip" aria-label="Sends by day">
                {strip.map((cell) => (
                  <div
                    key={cell.day}
                    className={`${cell.day === 0 ? 'is-anchor' : ''} ${cell.past ? 'is-past' : ''}`}
                  >
                    <span>{dayLabel(cell.date, { weekday: 'short' })}</span>
                    <strong>{dayLabel(cell.date, { day: 'numeric' })}</strong>
                    <span className="sequence-dots">
                      {cell.sends.map((tp, i) => (
                        <i
                          key={i}
                          className={`dot-${tp.channel}`}
                          title={`${formatLabel[tp.channel]}: ${tp.title}`}
                        />
                      ))}
                    </span>
                  </div>
                ))}
              </div>
              <Legend />
              {plan.length > live.length ? (
                <p className="sequence-warning" role="status">
                  {plural(plan.length - live.length, 'touchpoint')} would land
                  before today and will be skipped. Pick a later date to keep{' '}
                  {plan.length - live.length === 1 ? 'it' : 'them'}.
                </p>
              ) : null}
            </>
          ) : null}

          {step === 'designs' ? (
            <>
              <h3 className="sequence-title">Pick a look for each email</h3>
              <p className="sequence-note">
                {seasonal
                  ? `Only ${playbook.name} emails`
                  : `Only ${playbook.name.toLowerCase()} emails`}{' '}
                from brands you follow and brands in your niche. Leave it on
                GROS picks and GROS chooses.
              </p>
              {!designs ? (
                <p className="sequence-note" role="status">
                  Finding matching designs…
                </p>
              ) : designs.error ? (
                <p className="sequence-warning" role="status">
                  {designs.error}{' '}
                  <button
                    type="button"
                    className="campaign-text-button"
                    onClick={() =>
                      setResults((all) =>
                        Object.fromEntries(
                          Object.entries(all).filter(([k]) => k !== designKey)
                        )
                      )
                    }
                  >
                    Try again
                  </button>
                </p>
              ) : !library.length ? (
                <p className="sequence-note" role="status">
                  No {playbook.name} designs in your library or niche yet. GROS
                  will design these from your brand.
                </p>
              ) : null}
              <ul className="sequence-design-rows">
                {choices.map(({ tp, key, options, pick }) => (
                  <li key={key}>
                    <div className="sequence-design-head">
                      <strong>{tp.title}</strong>
                      <span>
                        {shortDate(tp.date)} · {relative(tp.day)}
                      </span>
                    </div>
                    <div
                      className="sequence-design-options"
                      role="radiogroup"
                      aria-label={`Design for ${tp.title}`}
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={!pick}
                        className="sequence-design-auto"
                        onClick={() =>
                          setPicks((p) => ({ ...p, [key]: undefined }))
                        }
                      >
                        GROS picks
                      </button>
                      {options.map((o) => (
                        <button
                          type="button"
                          role="radio"
                          key={o.id}
                          aria-checked={pick === o.id}
                          aria-label={`${o.subject} from ${o.brand}`}
                          onClick={() =>
                            setPicks((p) => ({ ...p, [key]: o.id }))
                          }
                        >
                          <CampaignPreview
                            title={o.subject}
                            channel="email_design"
                            html={o.html}
                            text={null}
                          />
                          <span>{o.brand}</span>
                        </button>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          {step === 'review' ? (
            <>
              <h3 className="sequence-title">Ready to set up</h3>
              <p className="sequence-note">
                {playbook.name} ·{' '}
                {intensities.find((l) => l.id === intensity)?.name} ·{' '}
                {live[0] ? shortDate(live[0].date) : ''} to{' '}
                {live.length ? shortDate(live[live.length - 1].date) : ''}
              </p>
              <dl className="sequence-totals">
                <div className="is-main">
                  <dt>Touchpoints</dt>
                  <dd>{live.length}</dd>
                </div>
                <div>
                  <dt>Designed emails</dt>
                  <dd>{counts.email_design}</dd>
                </div>
                <div>
                  <dt>Text emails</dt>
                  <dd>{counts.email_text}</dd>
                </div>
                <div>
                  <dt>SMS</dt>
                  <dd>{counts.sms}</dd>
                </div>
              </dl>
              <p className="sequence-note">
                GROS writes every message, designs the emails and saves them as
                drafts on these dates. Nothing sends.
              </p>
            </>
          ) : null}

          <div className="sequence-footer">
            {at > 0 ? (
              <button
                type="button"
                className="campaign-text-button"
                onClick={() => go(order[at - 1])}
              >
                <ArrowLeft size={18} /> Back
              </button>
            ) : (
              <span />
            )}
            {step === 'review' ? (
              <button
                type="button"
                className="campaign-button"
                disabled={!live.length || sent}
                onClick={submit}
              >
                Set up with GROS <ArrowRight size={18} />
              </button>
            ) : step !== 'sequence' ? (
              <button
                type="button"
                className="campaign-button"
                disabled={step === 'dates' && !live.length}
                onClick={() => go(order[at + 1])}
              >
                Continue <ArrowRight size={18} />
              </button>
            ) : null}
          </div>
        </section>

        <aside className="sequence-summary" aria-label="Your sequence">
          <h3>{playbook.name}</h3>
          <p>
            {plural(live.length, 'touchpoint')} ·{' '}
            {intensities.find((l) => l.id === intensity)?.name}
            {hasVariant(playbook, style) ? ` · ${styleName}` : ''}
          </p>
          <ol>
            {plan.map((tp, i) => {
              const Icon = campaignIcon[tp.channel]
              return (
                <li
                  key={i}
                  className={`${tp.day === 0 ? 'is-anchor' : ''} ${tp.past ? 'is-past' : ''}`}
                >
                  <span className="sequence-when">
                    <strong>{shortDate(tp.date)}</strong>
                    <span>{relative(tp.day)}</span>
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
        </aside>
      </div>
    </div>
  )
}

function Legend() {
  return (
    <p className="sequence-legend">
      <span>
        <i className="dot-email_design" aria-hidden="true" /> Designed email
      </span>
      <span>
        <i className="dot-email_text" aria-hidden="true" /> Text email
      </span>
      <span>
        <i className="dot-sms" aria-hidden="true" /> SMS
      </span>
    </p>
  )
}
