'use client'
import { useContext, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, Search } from 'lucide-react'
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
  label = 'Sequences'
}: {
  onPick: (playbook: Playbook) => void
  selected?: string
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
  'title' | 'date' | 'playbook' | 'intensity' | 'references' | 'skipped'
>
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
  references,
  holidays,
  audience,
  onSetup
}: {
  purpose?: string
  date: string
  today: string
  references: CampaignPageData['references']
  holidays: string[]
  audience?: AudienceIntent
  onSetup?: (choices: SequenceSetupChoices) => void
}) {
  const reply = useContext(CampaignReplyContext)
  const initial = findPlaybook(purpose)
  const [playbook, setPlaybook] = useState<Playbook>(initial ?? playbooks[0])
  const [step, setStep] = useState<Step>(initial ? 'intensity' : 'sequence')
  const [intensity, setIntensity] = useState<Intensity>('balanced')
  const firstDate = (p: Playbook) => {
    const ready = addDays(today, leadDays(p))
    return date > ready ? date : ready
  }
  const [anchor, setAnchor] = useState(() => firstDate(initial ?? playbooks[0]))
  const [dateTouched, setDateTouched] = useState(false)
  const [picks, setPicks] = useState<Record<number, string | undefined>>({})
  const [active, setActive] = useState<number | null>(null)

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
    setStep('intensity')
  }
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
  const referenceName = (id?: string) =>
    references.find((r) => r.id === id)?.subject

  function submit() {
    reply?.(
      sequenceBrief({
        playbook,
        intensity,
        anchorDate: anchor,
        touchpoints: plan,
        references: appliedPicks,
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
              <h3 className="sequence-title">Pick a look for each email</h3>
              <p className="sequence-note">
                Choose an email, then a design from your library. Leave it on
                GROS picks and GROS chooses.
              </p>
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
                    No followed-brand designs yet. GROS will design these from
                    your brand.
                  </p>
                )
              ) : null}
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
              <div className="campaign-view-actions">
                <button
                  type="button"
                  className={
                    onSetup ? 'campaign-text-button' : 'campaign-button'
                  }
                  disabled={!live.length || !reply}
                  onClick={submit}
                >
                  Set up with GROS <ArrowRight size={18} />
                </button>
                {onSetup ? (
                  <button
                    type="button"
                    className="campaign-button"
                    disabled={!live.length}
                    onClick={() =>
                      onSetup({
                        title: playbook.name,
                        date: anchor,
                        playbook: playbook.id,
                        intensity,
                        references: Object.fromEntries(
                          designed.flatMap(({ i }) =>
                            appliedPicks[i]
                              ? [[String(i), appliedPicks[i]!]]
                              : []
                          )
                        ),
                        skipped: plan.flatMap((tp, index) =>
                          tp.past || tp.needsNonOpeners ? [index] : []
                        )
                      })
                    }
                  >
                    Review drafts
                  </button>
                ) : null}
              </div>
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
