'use client'

import {
  useActionState,
  useId,
  useState,
  type CSSProperties,
  type ReactNode
} from 'react'
import { Minus, Plus } from 'lucide-react'
import { buttonClasses } from '@/components/gros/button'
import { useHydrated } from '@/components/ui/use-hydrated'
import {
  copyStyles,
  type CopyStyleKey,
  type VoicePick
} from '@/features/copy-styles/styles'
import { StyleWindow } from '@/features/copy-styles/style-window'
import type { Direction, LetterChoice } from './choices'
import { maxBrandWords } from './flow-model'
import { moved, picked, type Mix, type MixKey } from './mix-model'
import { saveDirection, saveWords, type SetupAnswer } from './setup-actions'
import styles from './setup.module.css'

/**
 * Words and Growth (ONB-NEW-001): the two pages where the owner chooses.
 * Real radio buttons and checkboxes, so a keyboard and a screen reader work
 * them as such; what he picks shows at once and is saved with one button.
 */
function Choices({
  name,
  label,
  value,
  options,
  onPick,
  big = false
}: {
  name: string
  label: string
  value: string
  options: readonly { key: string; name: string; about?: string }[]
  onPick: (key: string) => void
  /** Cards with a line under the name, instead of small buttons. */
  big?: boolean
}) {
  return (
    <fieldset className={styles.choices} data-big={big || undefined}>
      <legend className={big ? 'sr-only' : undefined}>{label}</legend>
      <div>
        {options.map((o) => (
          <label key={o.key} className={styles.pick}>
            <input
              type="radio"
              name={name}
              value={o.key}
              checked={value === o.key}
              onChange={() => onPick(o.key)}
            />
            <strong>{o.name}</strong>
            {o.about ? <span>{o.about}</span> : null}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function useSave(
  action: (state: SetupAnswer, form: FormData) => Promise<SetupAnswer>
) {
  const [state, dispatch, pending] = useActionState(action, {})
  const hydrated = useHydrated()
  return {
    error: pending ? undefined : state.error,
    dispatch,
    pending,
    hydrated
  }
}

function Save({
  label,
  save,
  note
}: {
  label: string
  save: ReturnType<typeof useSave>
  note?: string
}) {
  const id = useId()
  return (
    <div className={styles.end}>
      <p
        id={id}
        aria-live="polite"
        className={save.error ? styles.problem : styles.note}
      >
        {save.error ?? note ?? ''}
      </p>
      <div className={styles.endButtons}>
        <button
          type="submit"
          disabled={save.pending || !save.hydrated}
          aria-busy={save.pending}
          aria-describedby={save.error ? id : undefined}
          className={buttonClasses('main')}
        >
          {label}
        </button>
      </div>
    </div>
  )
}

function Box({
  title,
  note,
  children
}: {
  title: string
  note?: string
  children: ReactNode
}) {
  const id = useId()
  return (
    <section className={styles.card} aria-labelledby={id}>
      <div className={styles.panelHead}>
        <div>
          <h2 id={id}>{title}</h2>
          {note ? <p className={styles.note}>{note}</p> : null}
        </div>
      </div>
      {children}
    </section>
  )
}

const feels = [
  { key: 'note', name: 'Personal note' },
  { key: 'update', name: 'Quick update' },
  { key: 'story', name: 'Story' }
] as const
const signers = [
  { key: 'founder', name: 'The founder' },
  { key: 'team', name: 'The team' }
] as const
const links = [
  { key: 'text', name: 'Text link' },
  { key: 'button', name: 'Button' }
] as const
const extras = [
  { key: 'logo', name: 'Logo' },
  { key: 'photo', name: 'One photo' },
  { key: 'ps', name: 'P.S. line' }
] as const

/** Example words only: they show the shape, never what GROS will write. */
const example: Record<LetterChoice['feel'], string[]> = {
  note: [
    'A quick note from me. If you have been thinking about it, this is a good week to try it.'
  ],
  update: ['It is back in stock. Orders placed today leave tomorrow.'],
  story: [
    'It started on a slow Sunday, with a table full of samples and no plan.',
    'One of them stayed on that table all week. That is the one we make today.'
  ]
}

export function WordsForm({
  brand,
  logo,
  photo,
  product,
  founder,
  voice,
  pick: startPick,
  prohibitions,
  letter: start
}: {
  brand: string
  logo: string | null
  /** The best seller's picture, for the example. */
  photo: string | null
  product: string | null
  /** GROS found who the founder is, so a letter can be signed by them. */
  founder: boolean
  voice: string
  pick: VoicePick | null
  prohibitions: string
  letter: LetterChoice
}) {
  const save = useSave(saveWords)
  const [pick, setPick] = useState<VoicePick>(startPick ?? 'plain')
  /** The style whose examples are open. */
  const [shown, setShown] = useState<CopyStyleKey | null>(null)
  const [own, setOwn] = useState(startPick === 'own' ? voice : '')
  const [avoid, setAvoid] = useState(prohibitions)
  const [letter, setLetter] = useState(start)
  const set = <K extends keyof LetterChoice>(key: K, value: LetterChoice[K]) =>
    setLetter((l) => ({ ...l, [key]: value }))
  const link = `See ${product ?? 'the store'}`
  return (
    <>
      <form
        action={save.dispatch}
        aria-busy={save.pending}
        className={styles.stackWide}
      >
        <Box
          title="Your writing style"
          note="GROS writes your emails in it. Open one to read whole emails"
        >
          <fieldset className={styles.choices} data-big>
            <legend className="sr-only">Your writing style</legend>
            <div>
              {copyStyles.map((v) => (
                <div key={v.key} className={styles.stylePick}>
                  <label className={styles.pick}>
                    <input
                      type="radio"
                      name="pick"
                      value={v.key}
                      checked={pick === v.key}
                      onChange={() => setPick(v.key)}
                    />
                    <strong>{v.name}</strong>
                    <span>“{v.line}”</span>
                  </label>
                  <button
                    type="button"
                    aria-label={`See examples: ${v.name}`}
                    onClick={() => setShown(v.key)}
                  >
                    See examples
                  </button>
                </div>
              ))}
              <label className={styles.pick}>
                <input
                  type="radio"
                  name="pick"
                  value="own"
                  checked={pick === 'own'}
                  onChange={() => setPick('own')}
                />
                <strong>My own words</strong>
                <span>
                  {startPick === 'own' ? 'As you wrote it' : 'Say it yourself'}
                </span>
              </label>
            </div>
          </fieldset>
          {pick === 'own' ? (
            <label className={styles.words}>
              How your emails should sound
              <textarea
                name="voice"
                rows={3}
                maxLength={maxBrandWords}
                value={own}
                onChange={(e) => setOwn(e.target.value)}
              />
            </label>
          ) : null}
          <details className={styles.more}>
            <summary>
              {prohibitions ? 'Change what to avoid' : 'Add something to avoid'}
            </summary>
            <label className={styles.words}>
              Words and topics GROS never uses
              <textarea
                name="prohibitions"
                rows={2}
                maxLength={maxBrandWords}
                value={avoid}
                onChange={(e) => setAvoid(e.target.value)}
              />
            </label>
          </details>
        </Box>

        <Box title="Your text emails" note="Short letters without a design">
          <div className={styles.letterArea}>
            <div className={styles.letterPicks}>
              <Choices
                name="feel"
                label="Feels like"
                value={letter.feel}
                options={feels}
                onPick={(k) => set('feel', k as LetterChoice['feel'])}
              />
              <Choices
                name="signer"
                label="Signed by"
                value={letter.signer}
                options={signers}
                onPick={(k) => set('signer', k as LetterChoice['signer'])}
              />
              {letter.signer === 'founder' && !founder ? (
                <p className={styles.note}>
                  GROS found no founder’s name on your website. The team signs
                  until it does.
                </p>
              ) : null}
              <Choices
                name="link"
                label="Sends people to the store with"
                value={letter.link}
                options={links}
                onPick={(k) => set('link', k as LetterChoice['link'])}
              />
              <fieldset className={styles.choices}>
                <legend>Also add</legend>
                <div>
                  {extras.map((x) => (
                    <label key={x.key} className={styles.pick}>
                      <input
                        type="checkbox"
                        name={x.key}
                        value="1"
                        checked={letter[x.key]}
                        onChange={(e) => set(x.key, e.target.checked)}
                      />
                      <strong>{x.name}</strong>
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
            <div
              role="group"
              aria-label="Example text email"
              className={styles.letterView}
            >
              {letter.logo ? (
                logo ? (
                  // eslint-disable-next-line @next/next/no-img-element -- the store's own logo, shown as is
                  <img
                    src={logo}
                    alt={`${brand} logo`}
                    className={styles.letterLogo}
                  />
                ) : (
                  <strong>{brand}</strong>
                )
              ) : null}
              <p>Hi there,</p>
              <p>{example[letter.feel][0]}</p>
              {letter.photo ? (
                photo ? (
                  // eslint-disable-next-line @next/next/no-img-element -- the store's own product picture
                  <img
                    src={photo}
                    alt={product ?? 'Your product'}
                    className={styles.letterPhoto}
                  />
                ) : (
                  <p className={styles.note}>Your product photo</p>
                )
              ) : null}
              {example[letter.feel].slice(1).map((words) => (
                <p key={words}>{words}</p>
              ))}
              <p>
                <span
                  className={
                    letter.link === 'button'
                      ? styles.letterButton
                      : styles.letterLink
                  }
                >
                  {letter.link === 'button' ? 'Take a look' : link}
                </span>
              </p>
              <p>
                {letter.signer === 'founder' && founder
                  ? `The founder of ${brand}`
                  : `The ${brand} team`}
              </p>
              {letter.ps ? (
                <p>P.S. Any questions? Just reply to this email.</p>
              ) : null}
            </div>
          </div>
        </Box>
        <Save
          label="Looks right"
          save={save}
          note="Change this any time in setup"
        />
      </form>
      {shown ? (
        <StyleWindow
          style={shown}
          picked={pick}
          onShow={setShown}
          onPick={(key) => {
            setPick(key)
            setShown(null)
          }}
          onClose={() => setShown(null)}
        />
      ) : null}
    </>
  )
}

const ways: { key: MixKey; name: string; about: string }[] = [
  {
    key: 'offer',
    name: 'Offers',
    about: 'Codes, gifts and deals, always within your limit'
  },
  {
    key: 'product',
    name: 'Sales',
    about: 'Best sellers and reasons to buy, without a discount'
  },
  {
    key: 'education',
    name: 'Education',
    about: 'How to use it, what’s in it and why it works'
  },
  {
    key: 'story',
    name: 'Brand and community',
    about: 'Your story, your customers and what you stand for'
  }
]
const goals = [
  { key: 'new', name: 'New customers' },
  { key: 'loyal', name: 'Loyal customers' },
  { key: 'bigger', name: 'Bigger orders' },
  { key: 'known', name: 'A known brand' }
] as const
const slows = [
  {
    key: 'stay',
    name: 'Stay on my mix',
    about: 'Keep building the brand, even if it takes longer'
  },
  {
    key: 'offers',
    name: 'Add more offers for a while',
    about: 'Within your limit, then back to your mix'
  }
] as const

export function GrowthForm({
  start,
  maxOffers
}: {
  start: Direction
  /** Offers never take more than this many of ten. */
  maxOffers: number
}) {
  const save = useSave(saveDirection)
  const [mix, setMix] = useState<Mix>(start.mix)
  const [goal, setGoal] = useState(start.goal)
  const [slow, setSlow] = useState(start.slow)
  const only = ways.filter((w) => mix[w.key] > 0)
  return (
    <form
      action={save.dispatch}
      aria-busy={save.pending}
      className={styles.stackWide}
    >
      <Box title="How do you want to grow?" note="Pick as many as you like">
        <fieldset className={styles.choices} data-big>
          <legend className="sr-only">How do you want to grow?</legend>
          <div>
            {ways.map((w) => {
              const next = picked(mix, w.key, maxOffers)
              return (
                <label
                  key={w.key}
                  className={styles.pick}
                  data-off={next ? undefined : true}
                >
                  <input
                    type="checkbox"
                    checked={mix[w.key] > 0}
                    disabled={!next}
                    onChange={() => next && setMix(next)}
                  />
                  <strong>{w.name}</strong>
                  <span>{w.about}</span>
                </label>
              )
            })}
          </div>
        </fieldset>
      </Box>
      <Box title="Your mix" note="Out of every 10 emails">
        <ul className={styles.rows}>
          {only.map((w) => {
            const less = moved(mix, w.key, -1, maxOffers)
            const more = moved(mix, w.key, 1, maxOffers)
            return (
              <li key={w.key} className={styles.mix}>
                <strong>{w.name}</strong>
                <span
                  aria-hidden="true"
                  className={styles.bar}
                  style={{ '--share': `${mix[w.key] * 10}%` } as CSSProperties}
                />
                <button
                  type="button"
                  aria-label={`Fewer emails for ${w.name}`}
                  disabled={!less}
                  onClick={() => less && setMix(less)}
                >
                  <Minus size={18} aria-hidden="true" />
                </button>
                <output aria-live="polite">{mix[w.key]}</output>
                <button
                  type="button"
                  aria-label={`More emails for ${w.name}`}
                  disabled={!more}
                  onClick={() => more && setMix(more)}
                >
                  <Plus size={18} aria-hidden="true" />
                </button>
              </li>
            )
          })}
        </ul>
        {mix.offer >= maxOffers ? (
          <p className={styles.note}>
            Offers stop at {maxOffers} of 10, so shoppers still pay full price
          </p>
        ) : null}
        {ways.map((w) => (
          <input key={w.key} type="hidden" name={w.key} value={mix[w.key]} />
        ))}
      </Box>
      <Box title="What matters most a year from now?" note="Pick one">
        <Choices
          big
          name="goal"
          label="What matters most a year from now?"
          value={goal}
          options={goals}
          onPick={(k) => setGoal(k as Direction['goal'])}
        />
      </Box>
      <Box title="If email sales are slow for a month?">
        <Choices
          big
          name="slow"
          label="If email sales are slow for a month?"
          value={slow}
          options={slows}
          onPick={(k) => setSlow(k as Direction['slow'])}
        />
      </Box>
      <Save
        label="Set my direction"
        save={save}
        note="Your next plan follows this"
      />
    </form>
  )
}
