'use client'

import { usePressed } from '@/components/ui/use-pressed'
import type { Route } from 'next'
import { Heart, LogOut, Plus, ShoppingCart, UserPlus, X } from 'lucide-react'
import {
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
  useTransition
} from 'react'
import { Button, ButtonLink } from '@/components/gros/button'
import { useHydrated } from '@/components/ui/use-hydrated'
import type { OffersView } from './page'
import {
  maxOfferLabel,
  neverDiscountGroups,
  parseMoney,
  type ShopperGroup
} from './plan'
import {
  addOffer,
  removeOffer,
  saveOfferPlan,
  type OfferAnswer
} from './plan-actions'
import type { OfferSuggestion, OfferType } from './suggestions'
import { moneyWords, offerCards, type OfferCard } from './words'
import styles from './offers.module.css'

const types: { key: OfferType; name: string; label: string; hint: string }[] = [
  { key: 'percent', name: 'Percent off', label: '', hint: '' },
  { key: 'amount', name: 'Money off', label: '', hint: '$10 off' },
  {
    key: 'shipping',
    name: 'Free shipping',
    label: 'Free shipping',
    hint: 'Free shipping'
  },
  { key: 'gift', name: 'Free gift', label: '', hint: 'Free sample' },
  {
    key: 'access',
    name: 'Early access',
    label: 'Early access',
    hint: 'Early access'
  }
]

type Draft = {
  type: OfferType
  label: string
  percent: string
  code: string
  cost: string
  /** A percent code's last day, yyyy-mm-dd. */
  expires: string
}
const blank = (type: OfferType): Draft => ({
  type,
  label: types.find((t) => t.key === type)!.label,
  percent: '',
  code: '',
  cost: type === 'access' ? '0' : '',
  expires: ''
})

/** The rows of "Who gets what", in the order of the approved canvas. */
const rows = [
  {
    key: 'visitor',
    name: 'New visitor',
    who: 'In your popup and welcome email',
    icon: UserPlus
  },
  {
    key: 'leaving',
    name: 'About to leave',
    who: 'On a computer, closing the page with an empty cart',
    icon: LogOut
  },
  {
    key: 'big_cart',
    name: 'Big cart',
    who: 'A lot in the cart already',
    icon: ShoppingCart
  },
  {
    key: 'bought',
    name: 'Bought before',
    who: 'Signed in to their account in your store',
    icon: Heart
  }
] as const
type RowKey = (typeof rows)[number]['key']

const groupValue = (view: OffersView, group: ShopperGroup) => {
  const g = view.plan?.groups.find((x) => x.group === group)
  return g ? `${g.kind}:${g.id}` : ''
}

function CardOption({
  card,
  above
}: {
  card: OfferCard
  above: string | null
}) {
  return (
    <option value={card.value} disabled={!!above}>
      {card.label}
      {card.code ? ` (${card.code})` : ''}
      {above ? ` · ${above}` : ''}
    </option>
  )
}

/**
 * POP-OFFER-202: "What can GROS offer shoppers?", in setup and in Brand.
 * The owner sets the limits, lists what he is fine with giving, says who
 * gets which offer, and confirms. What new popups give follows from this and nothing else.
 */
export function OffersForm({
  view,
  from
}: {
  view: OffersView
  from: 'setup' | 'brand'
}) {
  const id = useId()
  const formId = `${id}form`
  const ready = useHydrated()
  const plan = view.plan
  const [state, save, saving] = useActionState(saveOfferPlan, {} as OfferAnswer)
  const [percent, setPercent] = useState(
    view.maxDiscountPercent === null ? '' : String(view.maxDiscountPercent)
  )
  const [maxCost, setMaxCost] = useState(
    plan?.maxCost == null ? '' : String(plan.maxCost)
  )
  const [chosen, setChosen] = useState<Record<RowKey, string>>(() => ({
    visitor: plan
      ? plan.newVisitor.kind === 'none'
        ? 'none'
        : `${plan.newVisitor.kind}:${plan.newVisitor.id}`
      : '',
    leaving: groupValue(view, 'leaving'),
    big_cart: groupValue(view, 'big_cart'),
    bought: groupValue(view, 'bought')
  }))
  const [bigCart, setBigCart] = useState(
    String(plan?.groups.find((g) => g.group === 'big_cart')?.over ?? '')
  )
  const [added, setAdded] = useState<OfferAnswer['added'] | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [changed, setChanged] = useState(false)
  const [removing, startRemove] = useTransition()
  const working = usePressed(removing)
  const [removeError, setRemoveError] = useState<string | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)

  const cards = offerCards(view)
  const money = (n: number) => moneyWords(n, view.currency)
  const percentLimit = /^\s*\d{1,3}\s*%?\s*$/.test(percent)
    ? parseInt(percent, 10)
    : null
  const costLimit = parseMoney(maxCost) ?? null
  // The margin floor (Settings) can allow less than the typed percent.
  const floorCap =
    view.capPercent !== null &&
    view.maxDiscountPercent !== null &&
    view.capPercent < view.maxDiscountPercent
      ? view.capPercent
      : 100
  const over = (card: OfferCard): string | null => {
    if (card.problem) return card.problem
    if (card.percent !== null) {
      if (percentLimit === null || card.percent > percentLimit)
        return percentLimit === null
          ? 'Set your percent limit first'
          : `Above your ${percentLimit}% limit`
      return card.percent > floorCap
        ? `Above the ${floorCap}% your margin allows`
        : null
    }
    if (card.cost === 0) return null
    if (costLimit === null) return 'Set your cost limit first'
    return card.cost! > costLimit
      ? `Above your ${money(costLimit)} limit`
      : null
  }
  const justAdded = added
    ? cards.find((c) =>
        added.code ? c.code === added.code : c.label === added.label
      )
    : undefined
  /** What a row shows: its choice while it can be given. */
  const shown = (key: RowKey) => {
    const fits = (v: string) =>
      cards.some((c) => c.value === v && !over(c)) ? v : ''
    if (key !== 'visitor') return fits(chosen[key])
    if (chosen.visitor === 'none') return 'none'
    // The first offer he adds is what new visitors get, until he says else.
    return fits(chosen.visitor) || (justAdded ? fits(justAdded.value) : '')
  }

  const confirm = !changed && !saving ? state.confirm : undefined
  const problem = saving ? {} : (state.fields ?? {})
  const edit = () => setChanged(true)
  useEffect(() => {
    const first = [
      'percent',
      'maxCost',
      ...rows.map((r) => r.key),
      'over'
    ].find((n) => state.fields?.[n])
    const input =
      first &&
      document.querySelector<HTMLElement>(
        `[form="${CSS.escape(formId)}"][name="${first}"]`
      )
    if (input) input.focus()
  }, [state, formId])

  const open = (next: Draft) => {
    setRemoveError(null)
    setDraft(next)
  }
  const suggest = (s: OfferSuggestion) =>
    open({
      ...blank(s.type),
      label: s.type === 'percent' ? '' : s.label,
      percent: s.percent === null ? '' : String(s.percent),
      code: s.code ?? ''
    })

  return (
    <div className={styles.form}>
      <form
        id={formId}
        action={save}
        onSubmit={() => setChanged(false)}
        // The answer keeps what was typed: every field here is controlled
        // or kept by the browser.
        onReset={(e) => e.preventDefault()}
      >
        <input type="hidden" name="from" value={from} />
        <input type="hidden" name="limitRevision" value={view.limitRevision} />
        <input type="hidden" name="revision" value={plan?.revision ?? 0} />
        {confirm ? <input type="hidden" name="confirmed" value="yes" /> : null}
      </form>

      <section
        className={`${styles.section} ${styles.limits}`}
        aria-labelledby={`${id}limit`}
      >
        <div className={styles.limitWords}>
          <h2 id={`${id}limit`}>Your limit</h2>
          <p className={styles.under}>
            The most you will give away. GROS never goes above it.
          </p>
        </div>
        <div className={styles.pair}>
          <TextField
            form={formId}
            name="percent"
            label="Percent off"
            value={percent}
            placeholder="15%"
            inputMode="numeric"
            error={problem.percent}
            onChange={(v) => {
              setPercent(v)
              edit()
            }}
          />
          <TextField
            form={formId}
            name="maxCost"
            label="Cost per order"
            value={maxCost}
            placeholder={money(8)}
            inputMode="decimal"
            error={problem.maxCost}
            onChange={(v) => {
              setMaxCost(v)
              edit()
            }}
          />
        </div>
      </section>

      <section className={styles.section} aria-labelledby={`${id}offers`}>
        <div className={styles.limitWords}>
          <h2 id={`${id}offers`} ref={heading} tabIndex={-1}>
            What shoppers can get
          </h2>
          <p className={styles.under}>
            Every offer you are fine with giving. You choose who gets which one
            below.
          </p>
        </div>
        <div className={styles.cards}>
          {cards.map((card) => {
            const above = over(card)
            return (
              <div
                key={card.value}
                className={styles.card}
                data-off={above ? true : undefined}
              >
                <span className={styles.cardWords}>
                  <strong>{card.label}</strong>
                  <span>
                    {above ??
                      [
                        card.cost === null
                          ? null
                          : `Costs you ${money(card.cost)}`,
                        card.code ? `Code ${card.code}` : 'No code needed'
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                  </span>
                </span>
                <button
                  type="button"
                  className={styles.remove}
                  aria-label={`Remove ${card.label}${card.code ? ` (${card.code})` : ''}`}
                  disabled={removing || !ready}
                  {...working(`${card.kind}:${card.id}`)}
                  onClick={() =>
                    startRemove(async () => {
                      const done = await removeOffer(card.kind, card.id)
                      setRemoveError(done.error ?? null)
                      if (!done.error) heading.current?.focus()
                    })
                  }
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            )
          })}
          {!draft ? (
            <button
              type="button"
              className={styles.addCard}
              disabled={!ready}
              onClick={() => open(blank('percent'))}
            >
              <Plus size={20} aria-hidden="true" />
              Add an offer
            </button>
          ) : null}
        </div>
        {removeError ? (
          <p role="alert" className={styles.problem}>
            {removeError}
          </p>
        ) : null}
        {!draft && view.suggestions.length ? (
          <div className={styles.found}>
            <span className={styles.under}>Found in your store:</span>
            {view.suggestions.map((s) => (
              <button
                key={s.key}
                type="button"
                className={styles.chip}
                disabled={!ready}
                aria-label={`Add ${s.label}`}
                onClick={() => suggest(s)}
              >
                {s.label}
              </button>
            ))}
          </div>
        ) : null}
        {draft ? (
          <AddOffer
            draft={draft}
            currency={view.currency}
            onDraft={setDraft}
            onClose={() => {
              setDraft(null)
              heading.current?.focus()
            }}
            onAdded={(what) => {
              setAdded(what)
              setDraft(null)
              edit()
              heading.current?.focus()
            }}
          />
        ) : null}
      </section>

      <section
        className={`${styles.section} ${styles.who}`}
        aria-labelledby={`${id}who`}
      >
        <div className={styles.limitWords}>
          <h2 id={`${id}who`}>Who gets what</h2>
          <p className={styles.under}>
            One popup, the right offer for each shopper. Nobody gets two, and
            closing the popup never earns a better one.
          </p>
        </div>
        <div className={styles.rows}>
          {rows.map(({ key, name, who, icon: Icon }) => {
            const value = shown(key)
            const card = cards.find((c) => c.value === value)
            const mine =
              key === 'visitor'
                ? card
                : (card ?? cards.find((c) => c.value === shown('visitor')))
            const error = problem[key]
            return (
              <div key={key} className={styles.row}>
                <span className={styles.rowIcon} aria-hidden="true">
                  <Icon size={20} strokeWidth={2} />
                </span>
                <span className={styles.cardWords}>
                  <strong>{name}</strong>
                  <span>{who}</span>
                </span>
                <span className={styles.rowPick}>
                  <select
                    name={key}
                    form={formId}
                    aria-label={`${name} gets`}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? `${id}${key}-error` : undefined}
                    value={value}
                    onChange={(e) => {
                      setChosen({ ...chosen, [key]: e.target.value })
                      setAdded(null)
                      edit()
                    }}
                  >
                    {key === 'visitor' ? (
                      <>
                        <option value="" disabled>
                          Choose an offer
                        </option>
                        {cards.map((c) => (
                          <CardOption key={c.value} card={c} above={over(c)} />
                        ))}
                        <option value="none">No offer</option>
                      </>
                    ) : (
                      <>
                        <option value="">Same as new visitors</option>
                        {cards.map((c) => (
                          <CardOption key={c.value} card={c} above={over(c)} />
                        ))}
                      </>
                    )}
                  </select>
                  {key === 'big_cart' && value ? (
                    <TextField
                      form={formId}
                      name="over"
                      label="Cart of at least"
                      value={bigCart}
                      placeholder={money(80)}
                      inputMode="decimal"
                      error={problem.over}
                      onChange={(v) => {
                        setBigCart(v)
                        edit()
                      }}
                    />
                  ) : null}
                  {error ? (
                    <span
                      id={`${id}${key}-error`}
                      role="alert"
                      className={styles.problem}
                    >
                      {error}
                    </span>
                  ) : null}
                </span>
                <span className={styles.rowCost}>
                  {mine
                    ? mine.cost === null
                      ? `${mine.percent}%`
                      : money(mine.cost)
                    : value === 'none'
                      ? money(0)
                      : ''}
                </span>
              </div>
            )
          })}
        </div>
      </section>

      <section className={styles.section} aria-labelledby={`${id}never`}>
        <div className={styles.limitWords}>
          <h2 id={`${id}never`}>Never discount these</h2>
          <p className={styles.under}>
            Your welcome email says so. Set the same rule on the code in your
            store.
          </p>
        </div>
        <div className={styles.checks}>
          {neverDiscountGroups.map((g) => (
            <label key={g.key} className={styles.check}>
              <input
                type="checkbox"
                name="never"
                form={formId}
                value={g.key}
                defaultChecked={
                  plan
                    ? plan.neverDiscount.includes(g.key)
                    : g.key === 'gift_cards'
                }
                onChange={edit}
              />
              {g.label}
            </label>
          ))}
        </div>
      </section>

      {confirm ? (
        <p role="alert" className={styles.warn}>
          {confirm}
        </p>
      ) : null}
      <div className={styles.foot}>
        <p
          aria-live="polite"
          className={state.error && !saving ? styles.problem : styles.under}
        >
          {(!saving && state.error) ||
            (from === 'setup'
              ? 'Change this any time in Brand.'
              : 'New popups use this. A live popup keeps its offer until you change it.')}
        </p>
        <div className={styles.buttons}>
          {from === 'brand' ? (
            <ButtonLink
              href={'/brand/offers' as Route}
              label="Cancel"
              kind="outline"
            />
          ) : null}
          <Button
            type="submit"
            form={formId}
            disabled={!ready || saving || !!draft}
            aria-busy={saving}
            label={confirm ? 'Save anyway' : 'Confirm offers'}
          />
        </div>
      </div>
    </div>
  )
}

function AddOffer({
  draft,
  currency,
  onDraft,
  onClose,
  onAdded
}: {
  draft: Draft
  currency: string | null
  onDraft: (draft: Draft) => void
  onClose: () => void
  onAdded: (what: NonNullable<OfferAnswer['added']>) => void
}) {
  const [state, setState] = useState<OfferAnswer>({})
  const [adding, start] = useTransition()
  const box = useRef<HTMLFormElement>(null)
  const type = types.find((t) => t.key === draft.type)!
  const problem = adding ? {} : (state.fields ?? {})
  const field = (name: Exclude<keyof Draft, 'type'>) => ({
    name,
    value: draft[name],
    error: problem[name],
    onChange: (v: string) => onDraft({ ...draft, [name]: v })
  })
  return (
    <form
      ref={box}
      className={styles.add}
      aria-label="Add an offer"
      onSubmit={(e) => {
        e.preventDefault()
        const form = new FormData(e.currentTarget)
        start(async () => {
          const answer = await addOffer({}, form)
          setState(answer)
          if (answer.added) onAdded(answer.added)
          else {
            const first = Object.keys(answer.fields ?? {})[0]
            if (first)
              box.current
                ?.querySelector<HTMLInputElement>(`[name="${first}"]`)
                ?.focus()
          }
        })
      }}
    >
      <fieldset className={styles.types}>
        <legend className="sr-only">What kind of offer?</legend>
        {types.map((t) => (
          <label key={t.key} className={styles.type}>
            <input
              type="radio"
              name="type"
              value={t.key}
              checked={draft.type === t.key}
              onChange={() => {
                setState({})
                onDraft({ ...blank(t.key), code: draft.code })
              }}
            />
            <span>{t.name}</span>
          </label>
        ))}
      </fieldset>
      <div className={styles.addFields}>
        {draft.type === 'percent' ? (
          <TextField
            {...field('percent')}
            label="Percent off"
            placeholder="15"
            inputMode="numeric"
          />
        ) : (
          <TextField
            {...field('label')}
            label="What shoppers see"
            placeholder={type.hint}
            maxLength={maxOfferLabel}
          />
        )}
        <TextField
          {...field('code')}
          label={draft.type === 'percent' ? 'Code' : 'Code (optional)'}
          placeholder={draft.type === 'percent' ? 'WELCOME15' : ''}
          maxLength={40}
        />
        {draft.type === 'percent' ? (
          <TextField
            {...field('expires')}
            label="Ends (optional)"
            type="date"
          />
        ) : (
          <TextField
            {...field('cost')}
            label="Costs you per order"
            placeholder={moneyWords(3, currency)}
            inputMode="decimal"
          />
        )}
      </div>
      <p className={styles.under}>
        {draft.type === 'access'
          ? 'New visitors join your list and hear first.'
          : draft.type === 'percent'
            ? 'Make the code in Shopify first. GROS only uses codes that work in your store.'
            : 'Make the code in Shopify first. Leave it empty only if your store adds this by itself.'}
      </p>
      {state.error && !adding ? (
        <p role="alert" className={styles.problem}>
          {state.error}
        </p>
      ) : null}
      <div className={styles.buttons}>
        <Button
          type="submit"
          size="row"
          disabled={adding}
          aria-busy={adding}
          label="Add"
        />
        <Button size="row" kind="quiet" label="Cancel" onClick={onClose} />
      </div>
    </form>
  )
}

function TextField({
  label,
  error,
  onChange,
  ...input
}: {
  label: string
  name: string
  value: string
  form?: string
  type?: 'text' | 'date'
  placeholder?: string
  maxLength?: number
  inputMode?: 'numeric' | 'decimal'
  error?: string
  onChange: (value: string) => void
}) {
  const id = useId()
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        autoComplete="off"
        spellCheck={false}
        {...input}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {error ? (
        <span id={`${id}-error`} role="alert" className={styles.problem}>
          {error}
        </span>
      ) : null}
    </div>
  )
}
