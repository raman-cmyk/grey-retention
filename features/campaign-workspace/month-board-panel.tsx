'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { campaignIcon } from './chat-ui'
import {
  campaignFormats,
  maxPlanCampaigns,
  formatLabel,
  type CampaignCard,
  type CampaignPlan
} from './contracts'
import { dateLabel, format } from './month-dates'
import { mixKindLabel, mixKinds, mixWords, type Mix } from './month-mix'
import {
  byDay,
  madeCard,
  madeFrom,
  newPlanned,
  planChoices,
  planMissing,
  type Planned,
  type PlanOptions
} from './month-board'
import { approvePlan } from './plan-approval-actions'
import { saveMonthPlan } from './month-board-actions'
import { MonthDesigns } from './month-designs'
import { setupCall } from './setup-client'
import type { SetupRow } from './setup-contract'
import { setupProducts } from './setup-defaults'

const monthDay = (date: string) =>
  format(date, { month: 'short', day: 'numeric' })
const weekday = (date: string) => format(date, { weekday: 'long' })

/**
 * CAMP-MONTH-001: the month beside the chat. What he changes here is the same
 * plan GROS changes when he asks for it in the chat.
 */
export function MonthBoard({
  plan,
  version,
  approval,
  replaces,
  chat,
  today,
  days,
  cards,
  working,
  owner,
  designing,
  setDesigning,
  refresh,
  hold,
  onDone
}: {
  plan: CampaignPlan
  /** The message this plan is from: a new one replaces what is shown. */
  version: string
  /** Null: this plan waits for him and is not on his calendar. */
  approval: { month: string | null } | null
  /** Older plans have ideas in this month, which approving replaces. */
  replaces: boolean
  chat: string
  today: string
  days: { from: string; to: string }
  cards: readonly CampaignCard[]
  /** GROS is answering: its plan and his own change must not cross. */
  working: boolean
  owner: boolean
  designing: boolean
  setDesigning: (on: boolean) => void
  refresh: () => void
  /** His change is being saved: GROS must not answer about the old list. */
  hold: (on: boolean) => void
  onDone: () => void
}) {
  const [options, setOptions] = useState<PlanOptions | null>(null)
  const [optionsError, setOptionsError] = useState('')
  const [setups, setSetups] = useState<SetupRow[] | null>(null)
  const [draft, setDraft] = useState<{ from: string; list: Planned[] } | null>(
    null
  )
  const [editing, setEditing] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  /** Approved just now: the page still reads it. */
  const [agreed, setAgreed] = useState('')
  const approving = useRef<{ version: string; request: string } | null>(null)
  const [seen, setSeen] = useState(version)
  if (seen !== version) {
    // GROS answered: the open line may be another email now.
    setSeen(version)
    setEditing(null)
  }
  const readSetups = useCallback(
    () =>
      setupCall<{ setups: SetupRow[] }>({ op: 'list' }).then(
        ({ setups: rows }) => setSetups(rows),
        () => undefined
      ),
    []
  )
  useEffect(() => {
    if (!owner) return
    let current = true
    void setupCall<{ options: PlanOptions }>({ op: 'options' }).then(
      ({ options: read }) => current && setOptions(read),
      (e: unknown) =>
        current &&
        setOptionsError(
          e instanceof Error ? e.message : 'Your products could not be read.'
        )
    )
    void readSetups()
    return () => {
      current = false
    }
  }, [owner, readSetups])

  const list = byDay(draft?.from === version ? draft.list : plan.campaigns)
  const made = (c: Planned) =>
    !!madeFrom(c, setups ?? []) || !!madeCard(c, cards)
  /** Saved: this list shows it, and waits until the page has it too. */
  const [settling, setSettling] = useState('')
  const pending = saving || settling === version
  const locked = working || pending || !owner
  useEffect(() => hold(pending), [hold, pending])
  useEffect(() => {
    if (!settling) return
    // A lost refresh never locks the list for good: the server still checks.
    const timer = setTimeout(() => setSettling(''), 10_000)
    return () => clearTimeout(timer)
  }, [settling])
  const approved = !!approval || agreed === version

  async function save(next: Planned[], change: string) {
    if (locked) return
    setDraft({ from: version, list: next })
    setSaving(true)
    setError('')
    const result = await saveMonthPlan({
      chat,
      request: crypto.randomUUID(),
      change,
      version,
      approved: approval ?? (approved ? { month: null } : null),
      plan: { title: plan.title, campaigns: next }
    }).catch(() => ({ error: 'Your change could not be saved. Try again.' }))
    setSaving(false)
    if ('error' in result) {
      setDraft(null)
      setError(result.error)
      return
    }
    setEditing(null)
    setSettling(version)
    refresh()
  }

  async function approve() {
    if (locked) return
    setSaving(true)
    setError('')
    // The same press again after a lost answer never approves twice.
    if (approving.current?.version !== version)
      approving.current = { version, request: crypto.randomUUID() }
    const result = await approvePlan({
      chat,
      request: approving.current.request,
      replaces,
      version,
      plan: { title: plan.title, campaigns: list }
    }).catch(() => ({ error: 'Your plan could not be approved. Try again.' }))
    setSaving(false)
    if ('error' in result) {
      setError(result.error)
      return
    }
    setAgreed(version)
    setSettling(version)
    setDesigning(true)
    refresh()
  }

  // A change GROS made since waits for him first.
  if (designing && owner && approved)
    return (
      <MonthDesigns
        chat={chat}
        list={list}
        options={options}
        optionsError={optionsError}
        setups={setups}
        readSetups={readSetups}
        cards={cards}
        today={today}
        locked={locked}
        choose={(index, design) =>
          save(
            list.map((c, i) =>
              i === index ? { ...c, reference: design.id } : c
            ),
            `I chose the design “${design.subject.slice(0, 80)}” for “${list[index]!.title}”.`
          )
        }
        fix={(index) => {
          setDesigning(false)
          setEditing(index)
        }}
        back={() => setDesigning(false)}
        refresh={refresh}
        onDone={onDone}
      />
    )

  const kinds = Object.fromEntries(
    mixKinds.map((k) => [k, list.filter((c) => c.kind === k).length])
  ) as Mix
  return (
    <div className="month-board" aria-busy={working || undefined}>
      <header>
        <div>
          <h3>{plan.title}</h3>
          <p>
            {list.length} {list.length === 1 ? 'email' : 'emails'}
            {mixWords(kinds) ? `: ${mixWords(kinds)}` : ''}
          </p>
        </div>
        {owner ? (
          <button
            type="button"
            className="campaign-text-button"
            disabled={locked || list.length >= maxPlanCampaigns}
            onClick={() => {
              const added = newPlanned(list, days, options)
              const next = byDay([...list, added])
              setDraft({ from: version, list: next })
              setEditing(next.indexOf(added))
            }}
          >
            <Plus size={16} aria-hidden="true" /> Add an email
          </button>
        ) : null}
      </header>
      {error ? (
        <p role="alert" className="month-error">
          {error}
        </p>
      ) : null}
      <ol className="month-rows" aria-label="Emails of this month">
        {list.map((c, index) => {
          const Icon = campaignIcon[c.channel]
          const done = made(c)
          // Its design is the next step, so a missing one is no problem here.
          const problem =
            options && !done
              ? planMissing(
                  { ...c, reference: c.reference ?? 'next' },
                  options,
                  today
                )
              : null
          if (editing === index && !done)
            return (
              <li key={`${version}:${index}`}>
                <PlanRowEditor
                  campaign={c}
                  options={options}
                  today={today}
                  locked={locked}
                  saving={saving}
                  cancel={() => {
                    setDraft(null)
                    setEditing(null)
                  }}
                  remove={
                    list.length > 1
                      ? () =>
                          void save(
                            list.filter((_, i) => i !== index),
                            `I took “${c.title}” out of the plan.`
                          )
                      : undefined
                  }
                  save={(next) =>
                    void save(
                      byDay(list.map((x, i) => (i === index ? next : x))),
                      next.title === c.title && next.date !== c.date
                        ? `I moved “${c.title}” to ${dateLabel(next.date)}.`
                        : `I changed “${next.title}”.`
                    )
                  }
                />
              </li>
            )
          const about = [
            c.kind ? mixKindLabel[c.kind] : '',
            c.products?.join(', '),
            c.offer ? `code ${c.offer}` : '',
            // Also the one that is used when the plan names nobody.
            c.audience ||
              options?.audiences.find(
                (a) => a.id === planChoices(c, options).audience
              )?.label
          ].filter(Boolean)
          const line = (
            <>
              <span className="month-row-day">
                <strong>{monthDay(c.date)}</strong>
                <small>{weekday(c.date)}</small>
              </span>
              <Icon size={20} aria-label={formatLabel[c.channel]} />
              <span className="month-row-words">
                <strong>{c.title}</strong>
                <span>{c.goal}</span>
                <small>{about.join(' · ')}</small>
                {problem ? <em>{problem}</em> : null}
              </span>
              {done ? <small>Made</small> : null}
            </>
          )
          return (
            <li key={`${version}:${index}`} data-kind={c.kind ?? undefined}>
              {owner && !done ? (
                <button
                  type="button"
                  className="month-row"
                  aria-label={`Change ${c.title}`}
                  disabled={locked}
                  onClick={() => {
                    setDraft(null)
                    setEditing(index)
                  }}
                >
                  {line}
                </button>
              ) : (
                <div className="month-row">{line}</div>
              )}
            </li>
          )
        })}
      </ol>
      {owner ? (
        <footer>
          <span>
            {approved
              ? 'On your calendar'
              : `Not on your calendar yet.${replaces ? ' Approving replaces the older ideas of this month. Emails you already made stay.' : ''}`}
          </span>
          <button
            type="button"
            className="campaign-button"
            disabled={locked || editing !== null}
            aria-busy={(saving && editing === null) || undefined}
            onClick={() => (approved ? setDesigning(true) : void approve())}
          >
            {approved ? 'Pick designs' : 'Approve plan'}
          </button>
        </footer>
      ) : null}
    </div>
  )
}

/** A name of the plan that this store does not have. */
const unknown = '?'

function PlanRowEditor({
  campaign,
  options,
  today,
  locked,
  saving,
  save,
  cancel,
  remove
}: {
  campaign: Planned
  options: PlanOptions | null
  today: string
  locked: boolean
  saving: boolean
  save: (next: Planned) => void
  cancel: () => void
  remove?: () => void
}) {
  const [c, setC] = useState(campaign)
  const set = (patch: Partial<Planned>) => setC((now) => ({ ...now, ...patch }))
  const choice = options ? planChoices(c, options) : null
  const products = setupProducts(options?.products ?? [])
  const valid =
    c.title.trim().length >= 2 && !!c.goal.trim() && !!c.date && c.date > today
  return (
    <form
      className="month-editor"
      aria-label={`Change ${campaign.title}`}
      onSubmit={(event) => {
        event.preventDefault()
        if (valid && !locked)
          save({ ...c, title: c.title.trim(), goal: c.goal.trim() })
      }}
    >
      <div className="month-editor-top">
        <label>
          <span>Email</span>
          <input
            value={c.title}
            maxLength={80}
            autoFocus
            onChange={(e) => set({ title: e.target.value })}
          />
        </label>
        <label>
          <span>Day</span>
          <input
            type="date"
            value={c.date}
            onChange={(e) => set({ date: e.target.value })}
          />
        </label>
        <button
          type="button"
          className="campaign-icon-button"
          aria-label="Stop changing this email"
          onClick={cancel}
        >
          <X size={20} />
        </button>
      </div>
      <label>
        <span>What it says</span>
        <textarea
          rows={2}
          maxLength={180}
          value={c.goal}
          onChange={(e) => set({ goal: e.target.value })}
        />
      </label>
      <div className="month-editor-choices">
        <label>
          <span>For</span>
          <select
            value={c.kind ?? ''}
            onChange={(e) =>
              set({ kind: mixKinds.find((k) => k === e.target.value) ?? null })
            }
          >
            {c.kind ? null : <option value="">News for customers</option>}
            {mixKinds.map((k) => (
              <option key={k} value={k}>
                {mixKindLabel[k]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Look</span>
          <select
            value={c.channel}
            onChange={(e) =>
              set({ channel: e.target.value as Planned['channel'] })
            }
          >
            {campaignFormats.map((f) => (
              <option key={f} value={f}>
                {formatLabel[f]}
              </option>
            ))}
          </select>
        </label>
        {options && choice ? (
          <>
            <label>
              <span>Product</span>
              <select
                value={
                  choice.productIds[0] ?? (c.products?.length ? unknown : '')
                }
                onChange={(e) => {
                  const picked = products.find((p) => p.id === e.target.value)
                  set({ products: picked ? [picked.title] : [] })
                }}
              >
                {!choice.productIds.length && c.products?.length ? (
                  <option value={unknown} disabled>
                    {c.products[0]}
                  </option>
                ) : null}
                <option value="">No product</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Offer</span>
              <select
                value={choice.offer ?? (c.offer ? unknown : '')}
                onChange={(e) => set({ offer: e.target.value || null })}
              >
                {!choice.offer && c.offer ? (
                  <option value={unknown} disabled>
                    {c.offer}
                  </option>
                ) : null}
                <option value="">No offer</option>
                {options.offers.map((o) => (
                  <option key={o.code} value={o.code}>
                    {o.percent}% off · {o.code}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Who</span>
              <select
                value={choice.audience}
                onChange={(e) =>
                  set({
                    audience:
                      options.audiences.find((a) => a.id === e.target.value)
                        ?.label ?? null
                  })
                }
              >
                <option value="">Choose who gets it</option>
                {options.audiences.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : null}
      </div>
      <div className="month-editor-actions">
        {remove ? (
          <button
            type="button"
            className="month-remove"
            disabled={locked}
            onClick={remove}
          >
            Take out of the plan
          </button>
        ) : null}
        <button
          type="submit"
          className="campaign-button"
          disabled={!valid || locked}
          aria-busy={saving || undefined}
        >
          Save
        </button>
      </div>
    </form>
  )
}
