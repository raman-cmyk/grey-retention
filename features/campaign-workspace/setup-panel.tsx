'use client'
import { Check, Sparkles } from 'lucide-react'
import { SmsDraftEditor } from './sms-draft-editor'
import { SmsReadinessCheck } from './sms-readiness-check'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { CampaignOpening } from './creation'
import { formatLabel } from './contracts'
import {
  addDays,
  findPlaybook,
  intensities,
  leadDays,
  playbooks,
  touchpointsFor
} from './playbooks'
import { setupInputSchema } from './setup-contract'
import type {
  SetupInput,
  SetupPreview,
  SetupRow,
  SetupResult
} from './setup-contract'
import { setupCall } from './setup-client'
import { localTimeCandidates } from '@/lib/local-time'
import { DesignFinder } from './design-finder'
import type { CampaignDesign } from './design-model'
import { CampaignPreview } from './preview'
import {
  defaultAudience,
  defaultProducts,
  referenceBrief,
  setupProducts,
  type SetupProduct
} from './setup-defaults'

type Options = {
  timezone: string
  products: SetupProduct[]
  audiences: { id: string; label: string }[]
  offers: { code: string; percent: number }[]
}
type Reference = { id: string; subject: string | null; html?: string }
export function CampaignSetupPanel({
  opening,
  today,
  references,
  resume,
  seed,
  onBack,
  editChat,
  onDone
}: {
  opening: CampaignOpening
  today: string
  references: Reference[]
  resume?: string
  seed?: Partial<SetupInput>
  onBack?: () => void
  editChat?: (input: SetupInput) => ReactNode
  onDone: () => void
}) {
  const [options, setOptions] = useState<Options | null>(null)
  const [row, setRow] = useState<SetupRow | null>(null)
  const [input, setInput] = useState<SetupInput>(() => {
    const p = findPlaybook(opening.purpose) ?? playbooks[0]!
    return {
      mode:
        opening.mode === 'sequence'
          ? 'sequence'
          : opening.reference
            ? 'steal'
            : 'single',
      title: opening.mode === 'sequence' ? p.name : 'One message',
      brief: '',
      date:
        opening.mode === 'sequence'
          ? addDays(today, leadDays(p) + 1)
          : addDays(opening.date, opening.date <= today ? 1 : 0),
      time: '10:00',
      channel: 'email_design',
      playbook: p.id,
      intensity: 'balanced',
      productIds: [],
      audience: opening.audience?.segmentId ?? '',
      offerCode: null,
      reference: opening.reference ?? null,
      references: {},
      skipped: [],
      ...seed
    }
  })
  const [editing, setEditing] = useState(false)
  const [productSearch, setProductSearch] = useState('')
  const [preview, setPreview] = useState<SetupPreview | null>(null)
  const [result, setResult] = useState<SetupResult | null>(null)
  const [busy, setBusy] = useState(true)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const inFlight = useRef(false)

  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [browsing, setBrowsing] = useState(false)
  const [pickedDesign, setPickedDesign] = useState<CampaignDesign | null>(null)
  const initialReferences = useRef(references)
  // Stable across a failed save response; retrying never creates another setup.
  const request = useRef<string | null>(null)
  useEffect(() => {
    let live = true
    async function load() {
      try {
        const [config, draft] = await Promise.all([
          setupCall<{ options: Options }>({ op: 'options' })
            .then((r) => ({ ...r, error: '' }))
            .catch(() => ({
              options: null,
              error:
                'Your brand sources could not be read. Saved campaign progress is still available.'
            })),
          resume
            ? setupCall<{ setup: SetupRow }>({ op: 'read', id: resume })
            : Promise.resolve(null)
        ])
        if (!live) return
        if (config.options) setOptions(config.options)
        if (config.error) setError(config.error)
        if (draft) {
          setRow(draft.setup)
          setInput(draft.setup.input)
          setSaved(true)
          if (draft.setup.state === 'submitted')
            setResult(draft.setup.result as SetupResult)
        } else if (config.options) {
          const loaded = config.options
          const subject =
            initialReferences.current.find((r) => r.id === opening.reference)
              ?.subject ?? 'Our products'
          setInput((i) => ({
            ...i,
            audience: i.audience || defaultAudience(loaded.audiences),
            ...(i.mode === 'steal'
              ? {
                  title:
                    i.title === 'One message' ? subject.slice(0, 120) : i.title,
                  brief: i.brief || referenceBrief,
                  productIds: i.productIds.length
                    ? i.productIds
                    : defaultProducts(loaded.products, subject)
                }
              : {})
          }))
        }
      } catch (e) {
        if (live)
          setError(e instanceof Error ? e.message : 'Setup unavailable.')
      } finally {
        if (live) setBusy(false)
      }
    }
    void load()
    return () => {
      live = false
    }
  }, [resume, opening.audience, opening.reference, loadAttempt])
  const change = (patch: Partial<SetupInput>) => {
    setInput((i) => ({ ...i, ...patch }))
    setSaved(false)
    setPreview(null)
    setError('')
  }
  const save = useCallback(
    async (review: boolean, create = false) => {
      if (busy || inFlight.current || (resume && !row)) return
      inFlight.current = true
      setBusy(true)
      setError('')
      try {
        request.current ??= crypto.randomUUID()
        const stored = await setupCall<{ setup: SetupRow }>({
          op: 'save',
          request: request.current,
          id: row?.id ?? null,
          revision: row?.revision ?? 0,
          input
        })
        setRow(stored.setup)
        setSaved(true)
        if (review) {
          const p = await setupCall<{ preview: SetupPreview }>({
            op: 'preview',
            id: stored.setup.id,
            revision: stored.setup.revision
          })
          if (create) {
            const answer = await setupCall<{ result: SetupResult }>({
              op: 'build',
              id: stored.setup.id,
              revision: stored.setup.revision,
              confirmed: true
            })
            setResult(answer.result)
          } else setPreview(p.preview)
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not save this setup.')
      } finally {
        inFlight.current = false
        setBusy(false)
      }
    },
    [busy, row, input, resume]
  )
  useEffect(() => {
    if (
      !options ||
      busy ||
      preview ||
      result ||
      saved ||
      error ||
      row?.state === 'submitted'
    )
      return
    if (!setupInputSchema.safeParse(input).success) return
    const timer = setTimeout(() => {
      void save(false)
    }, 1500)
    return () => clearTimeout(timer)
  }, [options, busy, preview, result, saved, error, row?.state, save, input])
  async function build() {
    if (!row || busy || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError('')
    try {
      const answer = await setupCall<{ result: SetupResult }>({
        op: 'build',
        id: row.id,
        revision: row.revision,
        confirmed: true
      })
      setResult(answer.result)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Build could not start.')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }
  const products = setupProducts(options?.products ?? [])
  const visibleProducts = products.filter(
    (p) =>
      input.productIds.includes(p.id) ||
      p.title.toLowerCase().includes(productSearch.trim().toLowerCase())
  )
  const p = findPlaybook(input.playbook ?? '')
  const selectedDesign =
    pickedDesign?.id === input.reference
      ? pickedDesign
      : references.find((r) => r.id === input.reference)
  const points =
    input.mode === 'sequence' && p
      ? touchpointsFor(p, input.intensity)
      : [
          {
            title: input.title,
            day: 0,
            channel: input.channel,
            needsNonOpeners: false
          }
        ]
  const hasEmail = points.some(
    (point, index) =>
      point.channel !== 'sms' &&
      !point.needsNonOpeners &&
      !input.skipped.includes(index)
  )
  const pointDate = (day: number) => {
    try {
      return addDays(input.date, day)
    } catch {
      return 'Choose a date'
    }
  }
  const ambiguous =
    options &&
    points.some(
      (m) =>
        localTimeCandidates(
          `${pointDate(m.day)}T${input.time}`,
          options.timezone
        ).length > 1
    )
  if (result)
    return (
      <section
        className="campaign-setup-body campaign-setup-done"
        aria-label="Campaign setup complete"
      >
        {error ? <p role="alert">{error}</p> : null}
        <span className="campaign-setup-check">
          <Check size={29} aria-hidden="true" />
        </span>
        <h3>
          {result.jobs.length + result.plannedSms}{' '}
          {result.jobs.length + result.plannedSms === 1
            ? 'message'
            : 'messages'}{' '}
          set up
        </h3>
        {result.plannedSms ? (
          <div>
            <p>
              {result.plannedSms} SMS{' '}
              {result.plannedSms === 1 ? 'draft' : 'drafts'}. Review recipients
              and quiet hours in Klaviyo before scheduling.
            </p>
            {row ? <SmsDraftEditor key={row.id} setup={row.id} /> : null}
            <SmsReadinessCheck />
          </div>
        ) : null}
        <p>Open the calendar to review your drafts.</p>
        <button className="campaign-button" type="button" onClick={onDone}>
          Open calendar
        </button>
      </section>
    )
  const CompactContainer = input.mode === 'steal' ? 'div' : 'form'
  return (
    <section className="campaign-setup-body" aria-label="Campaign setup">
      {error ? (
        <p role="alert" className="campaign-modal-error">
          {error}
        </p>
      ) : null}
      {busy ? (
        <p role="status">
          {options ? 'Saving your campaign…' : 'Reading your brand…'}
        </p>
      ) : null}
      {!busy && !options && !preview && error ? (
        <button
          type="button"
          className="campaign-text-button"
          onClick={() => {
            setError('')
            setBusy(true)
            setLoadAttempt((attempt) => attempt + 1)
          }}
        >
          Retry loading setup
        </button>
      ) : null}
      {preview ? (
        <>
          <h3>{input.title}</h3>
          <p>
            {preview.audience.label} · {preview.timezone}
          </p>
          <ol className="campaign-setup-review">
            {preview.messages.map((m) => (
              <li key={m.index}>
                <strong>{m.title}</strong> · {m.date} {m.time} ·{' '}
                {formatLabel[m.channel]}
                {m.reason ? <span>{m.reason}</span> : null}
              </li>
            ))}
          </ol>
          {preview.warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
          <div className="campaign-setup-actions">
            <button
              type="button"
              className="campaign-text-button"
              disabled={busy}
              onClick={() => setPreview(null)}
            >
              Change choices
            </button>
            <button
              type="button"
              className="campaign-button"
              disabled={busy}
              onClick={() => void build()}
            >
              Create drafts
            </button>
          </div>
        </>
      ) : options && input.mode !== 'sequence' ? (
        <CompactContainer
          className={`campaign-compact-setup ${input.mode === 'steal' ? 'campaign-steal-questions' : ''}`}
          onSubmit={(event) => {
            if (input.mode !== 'steal') {
              event.preventDefault()
              void save(true)
            }
          }}
        >
          {input.mode === 'single' && seed?.brief && onBack ? (
            <div className="campaign-setup-from-chat">
              <Sparkles size={19} aria-hidden="true" />{' '}
              <span>
                GROS filled this in from your chat. Change anything below.
              </span>
              <button type="button" onClick={onBack}>
                Back to chat
              </button>
            </div>
          ) : null}
          <fieldset disabled={busy}>
            <div className="campaign-compact-setup-content">
              {input.mode === 'steal' && selectedDesign?.html ? (
                <div className="campaign-steal-visual">
                  <CampaignPreview
                    title={selectedDesign.subject ?? input.title}
                    channel="email_design"
                    html={selectedDesign.html}
                    text={null}
                  />
                  <div>
                    <span>You picked</span>
                    {onBack ? (
                      <button type="button" onClick={onBack}>
                        Change
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}
              <div className="campaign-compact-fields">
                {input.mode === 'steal' ? (
                  <button
                    type="button"
                    className="campaign-text-button"
                    aria-expanded={editing}
                    onClick={() => setEditing((shown) => !shown)}
                  >
                    {editing ? 'Back to original' : 'Make changes'}
                  </button>
                ) : null}
                {editing && input.mode === 'steal' ? (
                  <section
                    className="campaign-steal-edit-chat"
                    aria-label="Talk to GROS"
                  >
                    <h3>Talk to GROS</h3>
                    {editChat ? (
                      editChat(input)
                    ) : (
                      <p role="alert">
                        GROS chat is unavailable. Reopen the campaign to
                        reconnect.
                      </p>
                    )}
                  </section>
                ) : null}
                {input.mode !== 'steal' ? (
                  <label className="campaign-compact-row">
                    <span>What</span>
                    <textarea
                      rows={1}
                      maxLength={300}
                      required
                      minLength={2}
                      aria-label="Tell GROS what this is for"
                      value={input.brief}
                      onChange={(e) =>
                        change({
                          brief: e.target.value,
                          title:
                            e.target.value.trim().slice(0, 120) || 'One message'
                        })
                      }
                      placeholder="Describe your campaign"
                    />
                  </label>
                ) : null}
                {hasEmail ? (
                  <label className="campaign-compact-row">
                    <span>Who</span>
                    <select
                      required
                      value={input.audience}
                      onChange={(e) => change({ audience: e.target.value })}
                    >
                      <option value="">Choose an engaged audience</option>
                      {options.audiences.map((audience) => (
                        <option key={audience.id} value={audience.id}>
                          {audience.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <p className="campaign-compact-row">
                    Choose an opted-in SMS segment when preparing the draft in
                    Klaviyo.
                  </p>
                )}
                <div className="campaign-compact-row">
                  <span>When</span>
                  <div className="campaign-compact-date">
                    <input
                      type="date"
                      aria-label="Date"
                      min={today}
                      required
                      value={input.date}
                      onChange={(e) => change({ date: e.target.value })}
                    />
                    <input
                      type="time"
                      aria-label={`Time · ${options.timezone}`}
                      required
                      value={input.time}
                      onChange={(e) => change({ time: e.target.value })}
                    />
                  </div>
                </div>
                {hasEmail && !options.audiences.length ? (
                  <p role="alert">
                    No verified engaged audience is available yet.{' '}
                    <a href="/audiences?tab=segments">Check audience sync</a>{' '}
                    before continuing.
                  </p>
                ) : null}
                {ambiguous ? (
                  <label className="campaign-compact-row">
                    <span>Clock change</span>
                    <select
                      value={input.occurrence ?? ''}
                      onChange={(e) =>
                        change({
                          occurrence: (e.target.value ||
                            undefined) as SetupInput['occurrence']
                        })
                      }
                    >
                      <option value="">Choose which time</option>
                      <option value="earlier">First occurrence</option>
                      <option value="later">Second occurrence</option>
                    </select>
                  </label>
                ) : null}
                {input.mode === 'single' ? (
                  <div className="campaign-compact-row">
                    <span>How</span>
                    <div
                      className="campaign-conversation-ideas"
                      role="group"
                      aria-label="Format"
                    >
                      {Object.entries(formatLabel).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          aria-pressed={input.channel === id}
                          onClick={() =>
                            change({ channel: id as SetupInput['channel'] })
                          }
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
                {input.mode === 'single' && input.channel === 'email_design' ? (
                  <div className="campaign-compact-row campaign-compact-design">
                    <span>Steal</span>
                    <div>
                      <div className="campaign-compact-design-tiles">
                        {references.slice(0, 3).map((ref, index) => (
                          <button
                            type="button"
                            aria-pressed={input.reference === ref.id}
                            key={ref.id}
                            onClick={() => change({ reference: ref.id })}
                          >
                            <CampaignPreview
                              title={ref.subject ?? 'Email design'}
                              html={ref.html ?? null}
                              text={null}
                              channel="email_design"
                            />
                            {index === 0 && !input.reference ? (
                              <small>GROS pick</small>
                            ) : null}
                            <span>{ref.subject ?? 'Email design'}</span>
                          </button>
                        ))}
                        {selectedDesign &&
                        !references
                          .slice(0, 3)
                          .some((ref) => ref.id === selectedDesign.id) ? (
                          <button
                            type="button"
                            aria-pressed="true"
                            onClick={() => setBrowsing(true)}
                          >
                            <CampaignPreview
                              title={
                                selectedDesign.subject ?? 'Selected design'
                              }
                              html={selectedDesign.html ?? null}
                              text={null}
                              channel="email_design"
                            />
                            <span>{selectedDesign.subject}</span>
                          </button>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        className="campaign-shelf-link"
                        onClick={() => setBrowsing(true)}
                      >
                        Search more designs
                      </button>
                    </div>
                  </div>
                ) : null}
                <details
                  className="campaign-compact-extras"
                  open={hasEmail && !input.productIds.length}
                >
                  <summary>
                    {hasEmail
                      ? input.mode === 'steal' && input.productIds.length
                        ? `${input.productIds.length} ${input.productIds.length === 1 ? 'product' : 'products'} selected · Campaign details`
                        : 'Products and campaign details'
                      : 'Campaign details'}
                  </summary>
                  {hasEmail ? (
                    <fieldset className="campaign-setup-products">
                      <legend>Products · choose up to 3</legend>
                      <input
                        type="search"
                        aria-label="Search products"
                        placeholder="Search products"
                        value={productSearch}
                        onChange={(e) => setProductSearch(e.target.value)}
                      />
                      {!visibleProducts.length ? (
                        <p>No matching products</p>
                      ) : null}
                      {visibleProducts.map((p) => (
                        <label key={p.id}>
                          <input
                            type="checkbox"
                            checked={input.productIds.includes(p.id)}
                            disabled={
                              !input.productIds.includes(p.id) &&
                              input.productIds.length >= 3
                            }
                            onChange={(e) =>
                              change({
                                productIds: e.target.checked
                                  ? [...input.productIds, p.id]
                                  : input.productIds.filter((id) => id !== p.id)
                              })
                            }
                          />
                          {p.title}
                        </label>
                      ))}
                    </fieldset>
                  ) : null}
                  <label>
                    Title
                    <input
                      value={input.title}
                      required
                      maxLength={120}
                      onChange={(e) => change({ title: e.target.value })}
                    />
                  </label>
                  {input.mode === 'single' ? (
                    <label>
                      Offer
                      <select
                        value={input.offerCode ?? ''}
                        onChange={(e) =>
                          change({ offerCode: e.target.value || null })
                        }
                      >
                        <option value="">No offer</option>
                        {options.offers.map((o) => (
                          <option key={o.code} value={o.code}>
                            {o.percent}% · {o.code}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  <button
                    type="button"
                    className="campaign-text-button"
                    onClick={() => void save(false)}
                  >
                    Save draft
                  </button>
                </details>
              </div>
            </div>
            {!(input.mode === 'steal' && editing) ? (
              <div className="campaign-compact-footer">
                <span role="status">
                  {saved
                    ? 'Draft saved'
                    : input.mode === 'steal'
                      ? 'Ready to make your version'
                      : 'Review your message before creating a draft.'}
                </span>
                <button
                  type={input.mode === 'steal' ? 'button' : 'submit'}
                  onClick={
                    input.mode === 'steal'
                      ? () => void save(true, true)
                      : undefined
                  }
                  className="campaign-button"
                  disabled={
                    hasEmail && (!input.productIds.length || !input.audience)
                  }
                >
                  {input.mode === 'steal' ? 'Steal design' : 'Set it up'}
                </button>
              </div>
            ) : null}
          </fieldset>
        </CompactContainer>
      ) : options ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void save(true)
          }}
        >
          <fieldset disabled={busy}>
            <div className="campaign-setup-fields">
              <label>
                Sequence
                <select
                  className="campaign-input"
                  value={input.playbook ?? ''}
                  onChange={(e) =>
                    change({
                      playbook: e.target.value,
                      title: findPlaybook(e.target.value)?.name ?? input.title,
                      skipped: [],
                      references: {}
                    })
                  }
                >
                  {playbooks.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Intensity
                <select
                  className="campaign-input"
                  value={input.intensity}
                  onChange={(e) =>
                    change({
                      intensity: e.target.value as SetupInput['intensity'],
                      skipped: [],
                      references: {}
                    })
                  }
                >
                  {intensities.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Title
                <input
                  className="campaign-input"
                  required
                  maxLength={120}
                  value={input.title}
                  onChange={(e) => change({ title: e.target.value })}
                />
              </label>
              <label>
                {p?.anchor ?? 'Launch date'}
                <input
                  className="campaign-input"
                  type="date"
                  required
                  min={today}
                  value={input.date}
                  onChange={(e) => change({ date: e.target.value })}
                />
              </label>
              <label>
                Time · {options.timezone}
                <input
                  className="campaign-input"
                  type="time"
                  required
                  value={input.time}
                  onChange={(e) => change({ time: e.target.value })}
                />
              </label>
              {ambiguous ? (
                <label>
                  If clocks change
                  <select
                    className="campaign-input"
                    value={input.occurrence ?? ''}
                    onChange={(e) =>
                      change({
                        occurrence: (e.target.value ||
                          undefined) as SetupInput['occurrence']
                      })
                    }
                  >
                    <option value="">Ask me if the time occurs twice</option>
                    <option value="earlier">First occurrence</option>
                    <option value="later">Second occurrence</option>
                  </select>
                </label>
              ) : null}
              {hasEmail ? (
                <label>
                  Who
                  <select
                    className="campaign-input"
                    required
                    value={input.audience}
                    onChange={(e) => change({ audience: e.target.value })}
                  >
                    <option value="">Choose an audience</option>
                    {options.audiences.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p>
                  Choose an opted-in SMS segment when you prepare this draft in
                  Klaviyo.
                </p>
              )}
              <label>
                Offer
                <select
                  className="campaign-input"
                  value={input.offerCode ?? ''}
                  onChange={(e) =>
                    change({ offerCode: e.target.value || null })
                  }
                >
                  <option value="">No offer</option>
                  {options.offers.map((o) => (
                    <option key={o.code} value={o.code}>
                      {o.percent}% · {o.code}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Design
                <select
                  className="campaign-input"
                  value={input.reference ?? ''}
                  onChange={(e) =>
                    change({
                      reference: e.target.value || null
                    })
                  }
                >
                  <option value="">GROS builds from your brand</option>
                  {input.reference &&
                  !references.some((r) => r.id === input.reference) ? (
                    <option value={input.reference}>
                      {selectedDesign?.subject ?? 'Saved design'}
                    </option>
                  ) : null}
                  {references.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.subject ?? 'Email design'}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {input.channel === 'email_design' || input.mode === 'sequence' ? (
              <div className="campaign-setup-design">
                {selectedDesign?.html ? (
                  <CampaignPreview
                    title={selectedDesign.subject ?? 'Selected email'}
                    channel="email_design"
                    html={selectedDesign.html}
                    text={null}
                  />
                ) : null}
                <button
                  type="button"
                  className="campaign-text-button"
                  aria-expanded={browsing}
                  onClick={() => setBrowsing((shown) => !shown)}
                >
                  {browsing
                    ? 'Close design search'
                    : selectedDesign
                      ? 'Change design'
                      : 'Browse designs'}
                </button>
              </div>
            ) : null}
            <label className="campaign-setup-brief">
              Tell GROS what this is for
              <textarea
                className="campaign-input"
                required
                minLength={2}
                maxLength={300}
                rows={3}
                value={input.brief}
                onChange={(e) => change({ brief: e.target.value })}
              />
            </label>
            <fieldset className="campaign-setup-products">
              <legend>Products · choose up to 3</legend>
              {options.products.map((product) => (
                <label key={product.id}>
                  <input
                    type="checkbox"
                    checked={input.productIds.includes(product.id)}
                    disabled={
                      !input.productIds.includes(product.id) &&
                      input.productIds.length >= 3
                    }
                    onChange={(e) =>
                      change({
                        productIds: e.target.checked
                          ? [...input.productIds, product.id]
                          : input.productIds.filter((id) => id !== product.id)
                      })
                    }
                  />
                  {product.title}
                </label>
              ))}
            </fieldset>
            {input.mode === 'sequence' ? (
              <fieldset className="campaign-setup-products">
                <legend>Messages</legend>
                {points.map((m, index) => (
                  <div key={index} className="campaign-setup-message">
                    <label>
                      <input
                        type="checkbox"
                        checked={
                          !m.needsNonOpeners && !input.skipped.includes(index)
                        }
                        disabled={m.needsNonOpeners}
                        onChange={(e) =>
                          change({
                            skipped: e.target.checked
                              ? input.skipped.filter((i) => i !== index)
                              : [...input.skipped, index]
                          })
                        }
                      />
                      {m.title} · {pointDate(m.day)} · {formatLabel[m.channel]}
                      {m.needsNonOpeners
                        ? ' · Set up after sending in Klaviyo'
                        : ''}
                    </label>
                    {m.channel === 'email_design' ? (
                      <select
                        aria-label={`Design for ${m.title}`}
                        className="campaign-input"
                        value={input.references[String(index)] ?? ''}
                        onChange={(e) => {
                          const refs = { ...input.references }
                          if (e.target.value)
                            refs[String(index)] = e.target.value
                          else delete refs[String(index)]
                          change({ references: refs })
                        }}
                      >
                        <option value="">Use the design choice above</option>
                        {references.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.subject ?? 'Email design'}
                          </option>
                        ))}
                      </select>
                    ) : null}
                  </div>
                ))}
              </fieldset>
            ) : null}
            {hasEmail && !options.products.length ? (
              <p role="alert">
                Choose featurable products on Brand before creating a campaign.
              </p>
            ) : null}
            {hasEmail && !options.audiences.length ? (
              <p role="alert">
                Refresh Klaviyo history and verify an engaged audience before
                creating a campaign.
              </p>
            ) : null}
            <div className="campaign-setup-actions">
              {onBack ? (
                <button
                  type="button"
                  className="campaign-text-button"
                  onClick={onBack}
                >
                  Back to sequence
                </button>
              ) : null}
              <button
                className="campaign-text-button"
                type="button"
                onClick={() => void save(false)}
              >
                Save draft
              </button>
              <span role="status">{saved ? 'Saved' : ''}</span>
              <button
                className="campaign-button"
                type="submit"
                disabled={
                  hasEmail && (!input.productIds.length || !input.audience)
                }
              >
                Review
              </button>
            </div>
          </fieldset>
        </form>
      ) : null}
      {browsing && !preview && options ? (
        <DesignFinder
          autoBrowse
          choose={(design) => {
            setPickedDesign(design)
            change({ reference: design.id })
            setBrowsing(false)
          }}
        />
      ) : null}
    </section>
  )
}

export function SavedCampaignSetups({
  onResume
}: {
  onResume: (id: string, date: string) => void
}) {
  const [rows, setRows] = useState<SetupRow[]>([]),
    [error, setError] = useState('')
  useEffect(() => {
    let live = true
    setupCall<{ setups: SetupRow[] }>({ op: 'list' })
      .then((r) => {
        if (live) setRows(r.setups)
      })
      .catch(() => {
        if (live)
          setError(
            'Saved campaign setups could not be read. Refresh this page to try again.'
          )
      })
    return () => {
      live = false
    }
  }, [])
  if (error) return <p role="alert">{error}</p>
  if (!rows.length) return null
  return (
    <section
      className="campaign-setup-saved"
      aria-label="Saved campaign setups"
    >
      <h2 className="type-heading">Your setups</h2>
      {rows.map((r) => (
        <button
          type="button"
          className="campaign-text-button"
          key={r.id}
          onClick={() => onResume(r.id, r.input.date)}
        >
          {r.input.title} ·{' '}
          {r.state === 'submitted' ? 'View progress' : 'Resume'}
        </button>
      ))}
    </section>
  )
}
