'use client'

import { useContext, useEffect, useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { CampaignReplyContext } from './reply-context'
import { monthDays } from './contracts'
import { PlanChoice } from './month-choice'
import { dateLabel, MonthDates, type KeyDate } from './month-dates'
import {
  mixCounts,
  mixKindDetail,
  mixKindLabel,
  mixKinds,
  mixPresets,
  mixStep,
  mixWords,
  type Mix
} from './month-mix'
import { offerLine } from './month-offer'
import { MonthOffers, type AddedOffer, type SavedOffer } from './month-offers'
import { MonthProducts } from './month-products'
import { setupCall } from './setup-client'
import { setupProducts, type SetupProduct } from './setup-defaults'
import { WinningIdeasChoice } from './winning-ideas'
import { useWinningIdeas } from './winning-ideas-client'
import { winningIdeaLines } from '@/features/winning-ideas/contract'

type Options = { products: SetupProduct[]; offers: SavedOffer[] }

export function MonthPlanSteps({ current }: { current: 1 | 2 | 3 }) {
  return (
    <ol className="campaign-month-steps" aria-label="Monthly planning steps">
      {['Set up', 'Planning', 'Pick designs'].map((step, index) => (
        <li
          key={step}
          aria-current={index + 1 === current ? 'step' : undefined}
          data-complete={index + 1 < current || undefined}
        >
          <span aria-hidden="true">{index + 1}</span>
          {step}
        </li>
      ))}
    </ol>
  )
}

const toggled = (list: string[], value: string, on: boolean) =>
  on
    ? [...list.filter((v) => v !== value), value]
    : list.filter((v) => v !== value)

/** CAMP-MONTH-001: everything a month starts from, on one full page. */
export function MonthPlanIntro({
  month,
  today,
  holidays,
  owner
}: {
  month: string
  today: string
  holidays: readonly { date: string; name: string }[]
  owner: boolean
}) {
  const reply = useContext(CampaignReplyContext)
  const start = month + '-01'
  const days = monthDays(month).filter((day) => day.current)
  const end = days.at(-1)?.date ?? start
  const from = start < today ? today : start

  const [cadence, setCadence] = useState(3)
  const [mix, setMix] = useState<Mix>(mixPresets[0]!.mix)
  const [options, setOptions] = useState<Options | null>(null)
  const [optionsFailed, setOptionsFailed] = useState(false)
  const winning = useWinningIdeas(month, owner)
  const [codes, setCodes] = useState<string[]>([])
  const [offers, setOffers] = useState<AddedOffer[]>([])
  const [offerWords, setOfferWords] = useState('')
  const [products, setProducts] = useState<string[]>([])
  const [again, setAgain] = useState<string[]>([])
  const [notes, setNotes] = useState('')
  const [dates, setDates] = useState<KeyDate[]>(() =>
    holidays
      .filter(({ date }) => date >= from && date <= end)
      .map(({ date, name }) => ({ date, name, on: true, own: false }))
  )
  const [day, setDay] = useState<string | null>(null)
  const [dayName, setDayName] = useState('')
  useEffect(() => {
    if (!owner) return
    let current = true
    void setupCall<{ options: Options }>({ op: 'options' }).then(
      ({ options }) => current && setOptions(options),
      () => current && setOptionsFailed(true)
    )
    return () => {
      current = false
    }
  }, [owner])

  const monthName = new Intl.DateTimeFormat('en-US', {
    month: 'long',
    timeZone: 'UTC'
  }).format(new Date(start + 'T12:00:00Z'))
  const eligibleDays = days.filter(({ date }) => date >= from).length
  const sends = eligibleDays
    ? Math.max(1, Math.min(16, Math.round((cadence * eligibleDays) / 7)))
    : 0
  const counts = mixCounts(mix, sends)
  const savedOffers = (options?.offers ?? [])
    .filter((o) => !o.expiresAt || o.expiresAt.slice(0, 10) >= from)
    .slice(0, 6)

  function plan() {
    const line = (name: string, values: string[]) =>
      values.length ? [name + ': ' + values.join('; ')] : []
    // Typed but not added yet: it still counts.
    const leftOffer = offerWords.trim()
    const leftDay = day && dayName.trim() ? `${day} ${dayName.trim()}` : ''
    reply?.(
      `Plan ${monthName}: ${sends} ${sends === 1 ? 'email' : 'emails'}, ${mixWords(counts, ', ')}.`,
      [
        `Planning dates: ${from} to ${end}. Plan ${sends} emails, about ${cadence} a week.`,
        `Mix: ${sends} emails: ${mixKinds.map((kind) => `${counts[kind]} ${kind}`).join(', ')}.`,
        ...line('Offers to promote', [
          ...savedOffers
            .filter((o) => codes.includes(o.code))
            .map((o) => `${o.percent}% off, code ${o.code}`),
          ...offers.filter((o) => o.on).map(offerLine),
          ...(leftOffer ? [`${leftOffer}, not checked yet`] : [])
        ]),
        ...line('Key dates', [
          ...dates.filter((d) => d.on).map((d) => `${d.date} ${d.name}`),
          ...(leftDay ? [leftDay] : [])
        ]),
        ...line(
          'Focus products',
          setupProducts(options?.products ?? [])
            .filter((p) => products.includes(p.id))
            .map((p) => p.title)
        ),
        ...winningIdeaLines(winning.now?.ideas ?? [], again),
        ...line('Other notes', notes.trim() ? [notes.trim()] : []),
        'This is everything I set up. Read the rest from my store and make the complete plan now.'
      ].join('\n')
    )
  }

  return (
    // No form: Enter in a field adds that thing and never starts the plan.
    <div className="month-plan">
      <div className="month-columns">
        <div>
          <section aria-labelledby="month-cadence">
            <h3 id="month-cadence">Emails per week</h3>
            <div className="month-line">
              <div
                role="group"
                aria-label="Emails per week"
                className="month-numbers"
              >
                {[1, 2, 3, 4, 5].map((count) => (
                  <button
                    key={count}
                    type="button"
                    aria-pressed={cadence === count}
                    onClick={() => setCadence(count)}
                  >
                    {count}
                  </button>
                ))}
              </div>
              <p>
                {sends} {sends === 1 ? 'email' : 'emails'} in {monthName}
              </p>
            </div>
          </section>
          <section aria-labelledby="month-mix">
            <div className="month-line">
              <h3 id="month-mix">Mix</h3>
              <div
                role="group"
                aria-label="Mix of emails"
                className="month-presets"
              >
                {mixPresets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={mixKinds.every(
                      (k) => counts[k] === mixCounts(preset.mix, sends)[k]
                    )}
                    onClick={() => setMix(preset.mix)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="month-bar" aria-hidden="true">
              {mixKinds.map((kind) =>
                counts[kind] ? (
                  <span
                    key={kind}
                    data-kind={kind}
                    style={{ flexGrow: counts[kind] }}
                  />
                ) : null
              )}
            </div>
            <ul className="month-kinds">
              {mixKinds.map((kind) => {
                const less = mixStep(mix, sends, kind, -1)
                const more = mixStep(mix, sends, kind, 1)
                const label = mixKindLabel[kind]
                return (
                  <li key={kind} data-kind={kind}>
                    <span>
                      <strong>{label}</strong>
                      <small>{mixKindDetail[kind]}</small>
                    </span>
                    <span className="month-step">
                      <button
                        type="button"
                        aria-label={'One ' + label + ' email less'}
                        disabled={!less}
                        onClick={() => less && setMix(less)}
                      >
                        <Minus size={16} aria-hidden="true" />
                      </button>
                      <output aria-label={label + ' emails'}>
                        {counts[kind]}
                      </output>
                      <button
                        type="button"
                        aria-label={'One ' + label + ' email more'}
                        disabled={!more}
                        onClick={() => more && setMix(more)}
                      >
                        <Plus size={16} aria-hidden="true" />
                      </button>
                    </span>
                  </li>
                )
              })}
            </ul>
          </section>
          <section aria-labelledby="month-offers">
            <h3 id="month-offers">Offers</h3>
            <MonthOffers
              saved={savedOffers}
              picked={codes}
              pick={(code, on) => setCodes((now) => toggled(now, code, on))}
              added={offers}
              change={setOffers}
              words={offerWords}
              setWords={setOfferWords}
              from={from}
              to={end}
              ai={owner}
            />
          </section>
          {owner ? (
            <section aria-labelledby="month-products">
              <h3 id="month-products">Products to feature</h3>
              {options?.products.length ? (
                <MonthProducts
                  products={options.products}
                  picked={products}
                  pick={(id, on) => setProducts((now) => toggled(now, id, on))}
                />
              ) : (
                <p role="status" className="month-hint">
                  {optionsFailed
                    ? 'Your products and codes could not be read. You can still plan: name them under “Anything else”.'
                    : options
                      ? 'No products yet.'
                      : 'Reading your products…'}
                </p>
              )}
            </section>
          ) : null}
        </div>
        <div>
          <section aria-labelledby="month-dates">
            <h3 id="month-dates">Key dates</h3>
            <MonthDates
              month={month}
              from={from}
              dates={dates}
              change={setDates}
              day={day}
              setDay={setDay}
              name={dayName}
              setName={setDayName}
            />
          </section>
          {owner ? (
            <section aria-labelledby="month-winners">
              <h3 id="month-winners">Winning ideas to build on</h3>
              <WinningIdeasChoice
                monthName={monthName}
                read={winning.now}
                again={winning.again}
                picked={again}
                pick={(id, on) => setAgain((now) => toggled(now, id, on))}
              />
            </section>
          ) : null}
          <section>
            <h3>
              <label htmlFor="month-notes">Anything else</label>
            </h3>
            <textarea
              id="month-notes"
              placeholder="e.g. We’re low on gift sets until the 10th"
              rows={2}
              maxLength={500}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </section>
        </div>
      </div>
      <footer className="campaign-modal-footer">
        <div>
          <Link href="/plan/strategy" className="campaign-text-button">
            Open existing strategy
          </Link>
          <button
            className="campaign-button"
            disabled={!reply || !eligibleDays}
            type="button"
            onClick={plan}
          >
            Plan my month
          </button>
        </div>
      </footer>
    </div>
  )
}
