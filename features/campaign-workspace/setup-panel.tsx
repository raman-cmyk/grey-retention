'use client'
import { usePressed } from '@/components/ui/use-pressed'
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
import {
  briefLimit,
  isMessage,
  needsProduct,
  setupInputSchema,
  setupNeedOf
} from './setup-contract'
import { SetupFix } from './setup-fix'
import type {
  SetupInput,
  SetupNeedKey,
  SetupPreview,
  SetupRow,
  SetupResult
} from './setup-contract'
import { setupCall } from './setup-client'
import { localTimeCandidates } from '@/lib/local-time'
import { CreditNote } from '@/features/credits/note'
import { openDay, type ClosedDays } from '@/features/holidays/closed-days'
import { SegmentSelect } from '@/features/segments/segment-select'
import type { MadeSegment } from '@/features/segments/service'
import { DesignFinder } from './design-finder'
import { LetterCheck } from './letter-check'
import type { CampaignDesign } from './design-model'
import { CampaignPreview } from './preview'
import { StealCheck, StealHandoff } from './steal-flow'
import { stealClaudeUrl } from '@/features/client-design/skill'
import { GenerationSteps } from './generation-steps'
import { ReferenceCampaignModal } from '@/features/email-replica/campaign-modal'
import {
  defaultAudience,
  defaultProducts,
  keepListed,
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
/**
 * Opened in the same Send an email session. Step autosaves and the build
 * share one serialized writer, so moving or retrying never makes another campaign.
 */
export type GuidedCheck = {
  request: string
  row: SetupRow | null
  title: (input: SetupInput, products: SetupProduct[]) => string
  /** The group the idea is for; not a Klaviyo segment yet. */
  who?: string
  toDesigns: () => void
  /** Kept by the window, so closing it never loses them. */
  onInput: (input: SetupInput) => void
  onSaved: (row: SetupRow) => void
  /** While it saves or builds, no answer around it may change. */
  onBuilding: (building: boolean) => void
  /** GROS is still answering him: build waits for it. */
  wait: boolean
  /** GROS-ASK-003: what he asked GROS to change in the written email. */
  rewrite: { id: string; ask: string } | null
  /** That change is being written. */
  onRewrite: (id: string) => void
  /** `open`: this panel is still on screen. */
  onBuilt: (open: boolean) => void
  /** Same serialized writer as the Describe and design steps. */
  persist?: (input: SetupInput) => Promise<SetupRow>
  autoBuild?: boolean
  onReady?: () => void
}
export function CampaignSetupPanel({
  opening,
  today,
  closed,
  references,
  resume,
  seed,
  onBack,
  editChat,
  onClaudeOpening,
  onStealQueued,
  guided,
  onDone
}: {
  opening: CampaignOpening
  today: string
  /** GROS-SMART-011: a day this window suggests is never one of these. */
  closed?: ClosedDays[] | null
  references: Reference[]
  resume?: string
  seed?: Partial<SetupInput>
  onBack?: () => void
  editChat?: (input: SetupInput) => ReactNode
  onClaudeOpening?: (campaignId: string) => void
  onStealQueued?: (campaignId: string) => void
  guided?: GuidedCheck
  onDone: () => void
}) {
  /** The chosen group, by name, as this window opened. */
  const [group] = useState(opening.audience?.name ?? guided?.who)
  /** What is known about a group with no segment yet, to describe it from. */
  const groupWords = opening.audience?.segmentId
    ? undefined
    : (opening.audience?.rule ?? group)
  const [options, setOptions] = useState<Options | null>(null)
  const addSegment = (segment: MadeSegment) =>
    setOptions((now) =>
      now
        ? {
            ...now,
            audiences: [
              ...now.audiences.filter(({ id }) => id !== segment.id),
              segment
            ]
          }
        : now
    )
  const [row, setRow] = useState<SetupRow | null>(guided?.row ?? null)
  const [resumedReference, setResumedReference] = useState<Reference | null>(
    null
  )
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
          : opening.date <= today
            ? openDay(addDays(opening.date, 1), closed)
            : opening.date,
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
  const [immediate, setImmediate] = useState(false)
  const [productSearch, setProductSearch] = useState('')
  const [preview, setPreview] = useState<SetupPreview | null>(null)
  const [result, setResult] = useState<SetupResult | null>(() =>
    guided?.row?.state === 'submitted'
      ? (guided.row.result as SetupResult)
      : null
  )
  const [busy, setBusy] = useState(true)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const inFlight = useRef(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const [error, setError] = useState('')
  // ONB-203: what stopped it, when the owner can fix it here.
  const [fix, setFix] = useState<{
    need: SetupNeedKey
    message: string
    open: boolean
  } | null>(null)
  const [saved, setSaved] = useState(false)
  const [browsing, setBrowsing] = useState(false)
  const [pickedDesign, setPickedDesign] = useState<CampaignDesign | null>(null)
  const initialReferences = useRef(references)
  const guidedAtOpen = useRef(!!guided)
  // Stable across a failed save response; retrying never creates another setup.
  const request = useRef<string | null>(guided?.request ?? null)
  useEffect(() => {
    let live = true
    async function load() {
      try {
        const [config, draft] = await Promise.all([
          setupCall<{ options: Options }>({ op: 'options' })
            .then((r) => ({ ...r, error: '', need: null }))
            .catch((e: unknown) => ({
              options: null,
              need: setupNeedOf(e),
              error:
                setupNeedOf(e) && e instanceof Error
                  ? e.message
                  : 'Your brand sources could not be read. Saved campaign progress is still available.'
            })),
          resume
            ? setupCall<{ setup: SetupRow; reference?: Reference | null }>({
                op: 'read',
                id: resume
              })
            : Promise.resolve(null)
        ])
        if (!live) return
        if (config.options) setOptions(config.options)
        if (config.error) setError(config.error)
        if (config.need)
          setFix({ need: config.need, message: config.error, open: true })
        if (draft) {
          setRow(draft.setup)
          setInput(draft.setup.input)
          setResumedReference(draft.reference ?? null)
          setSaved(true)
          if (draft.setup.state === 'submitted')
            setResult(draft.setup.result as SetupResult)
        } else if (config.options) {
          const loaded = config.options
          const subject =
            initialReferences.current.find((r) => r.id === opening.reference)
              ?.subject ?? 'Our products'
          setInput((i) =>
            guidedAtOpen.current
              ? i
              : {
                  ...keepListed(i, loaded.products),
                  // A chosen group that is not a Klaviyo segment yet is never
                  // swapped for another audience without a word.
                  audience:
                    i.audience ||
                    (group ? '' : defaultAudience(loaded.audiences)),
                  ...(i.mode === 'steal'
                    ? {
                        title:
                          i.title === 'One message'
                            ? subject.slice(0, 120)
                            : i.title,
                        brief: i.brief || referenceBrief,
                        productIds: i.productIds.length
                          ? i.productIds
                          : defaultProducts(loaded.products, subject)
                      }
                    : {})
                }
          )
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
  }, [resume, group, opening.reference, loadAttempt])
  /** He asked for the product list although he picked in the planner. */
  const [changing, setChanging] = useState(false)
  const change = (wish: Partial<SetupInput>) => {
    // Other words or another code: the written email is not this one any more.
    const patch: Partial<SetupInput> =
      input.letter &&
      !('letter' in wish) &&
      ['brief', 'offerCode', 'productIds', 'channel'].some((k) => k in wish)
        ? { ...wish, letter: undefined }
        : wish
    setInput((i) => ({ ...i, ...patch }))
    guided?.onInput({ ...input, ...patch })
    setSaved(false)
    setPreview(null)
    setError('')
  }
  const save = useCallback(
    async (review: boolean, intent?: 'scheduled' | 'now' | 'letter') => {
      if (busy || inFlight.current || (resume && !row)) return
      const claude =
        intent === 'now' && !guided ? window.open('', '_blank') : null
      if (claude) claude.opener = null
      inFlight.current = true
      setBusy(true)
      guided?.onBuilding(true)
      setError('')
      try {
        if (intent && row) {
          // The build may have committed before its response was lost. Look up
          // that exact setup before attempting any save, preview or submission.
          const recovered = await setupCall<{ setup: SetupRow }>({
            op: 'read',
            id: row.id
          })
          if (recovered.setup.state === 'submitted') {
            setRow(recovered.setup)
            setResult(recovered.setup.result as SetupResult)
            guided?.onSaved(recovered.setup)
            guided?.onBuilt(mounted.current)
            return
          }
        }
        request.current ??= crypto.randomUUID()
        const toSave = guided
          ? { ...input, title: guided.title(input, options?.products ?? []) }
          : input
        const stored = guided?.persist
          ? { setup: await guided.persist(toSave) }
          : await setupCall<{ setup: SetupRow }>({
              op: 'save',
              request: request.current,
              id: row?.id ?? null,
              revision: row?.revision ?? 0,
              input: toSave
            })
        setRow(stored.setup)
        guided?.onSaved(stored.setup)
        setSaved(true)
        if (stored.setup.state === 'submitted') {
          setResult(stored.setup.result as SetupResult)
          guided?.onBuilt(mounted.current)
          return
        }
        if (review) {
          const p = await setupCall<{ preview: SetupPreview }>({
            op: 'preview',
            id: stored.setup.id,
            revision: stored.setup.revision
          })
          if (intent) {
            const answer = await setupCall<{
              result: SetupResult
              setup?: SetupRow
            }>({
              op: 'build',
              id: stored.setup.id,
              revision: stored.setup.revision,
              confirmed: true
            })
            if (answer.setup) {
              setRow(answer.setup)
              guided?.onSaved(answer.setup)
            }
            if (intent === 'letter') {
              guided?.onBuilt(mounted.current)
              setResult(answer.result)
              return
            }
            const job = answer.result.jobs.find(
              ({ kind }) => kind === 'reference'
            )
            guided?.onBuilt(mounted.current)
            if (!job)
              throw new Error(
                'Your Claude design job is unavailable. Reopen the campaign to try again.'
              )
            if (claude && !claude.closed)
              claude.location.replace(stealClaudeUrl(job.id))
            if (intent === 'now' && onClaudeOpening) {
              if (mounted.current) onClaudeOpening(job.id)
            } else {
              setImmediate(intent === 'now')
              setResult(answer.result)
            }
          } else setPreview(p.preview)
        }
      } catch (e) {
        claude?.close()
        const message =
          e instanceof Error ? e.message : 'Could not save this setup.'
        const need = setupNeedOf(e)
        if (need) {
          // What can be shown may have changed since the setup opened.
          const fresh = await setupCall<{ options: Options }>({
            op: 'options'
          }).catch(() => null)
          if (fresh) {
            setOptions(fresh.options)
            // Guided setups keep their own answers.
            if (!guided) setInput((i) => keepListed(i, fresh.options.products))
          }
          setFix({ need, message, open: true })
        } else setError(message)
      } finally {
        inFlight.current = false
        setBusy(false)
        guided?.onBuilding(false)
      }
    },
    [busy, row, input, resume, onClaudeOpening, guided, options]
  )
  const selectedDesign =
    pickedDesign?.id === input.reference
      ? pickedDesign
      : resumedReference?.id === input.reference
        ? resumedReference
        : references.find((r) => r.id === input.reference)
  // Choosing a design is the owner's generation request. The saved setup and
  // its existing atomic build command retain one job through reload and retry.
  const started = useRef(false)
  useEffect(() => {
    if (
      !guided?.autoBuild ||
      guided.wait ||
      busy ||
      !options ||
      result ||
      error ||
      started.current
    )
      return
    started.current = true
    void save(true, 'scheduled')
  }, [guided?.autoBuild, guided?.wait, busy, options, result, error, save])
  useEffect(() => {
    if (
      guided ||
      !options ||
      busy ||
      preview ||
      result ||
      saved ||
      error ||
      row?.state === 'submitted' ||
      (input.reference && !selectedDesign)
    )
      return
    if (!setupInputSchema.safeParse(input).success) return
    const timer = setTimeout(() => {
      void save(false)
    }, 1500)
    return () => clearTimeout(timer)
  }, [
    guided,
    options,
    busy,
    preview,
    result,
    saved,
    error,
    row?.state,
    save,
    input,
    selectedDesign
  ])
  async function build() {
    if (!row || busy || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    guided?.onBuilding(true)
    setError('')
    try {
      const answer = await setupCall<{ result: SetupResult }>({
        op: 'build',
        id: row.id,
        revision: row.revision,
        confirmed: true
      })
      guided?.onBuilt(mounted.current)
      setResult(answer.result)
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Build could not start.'
      const need = setupNeedOf(e)
      // Back to the choices: the fix changes one of them.
      if (need) {
        setPreview(null)
        setFix({ need, message, open: true })
      } else setError(message)
    } finally {
      inFlight.current = false
      setBusy(false)
      guided?.onBuilding(false)
    }
  }
  const held = busy || !!guided?.wait
  const working = usePressed(busy)
  const products = setupProducts(options?.products ?? [])
  const visibleProducts = products.filter(
    (p) =>
      input.productIds.includes(p.id) ||
      p.title.toLowerCase().includes(productSearch.trim().toLowerCase())
  )
  const p = findPlaybook(input.playbook ?? '')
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
  /** Only his own words: no product and no offer to choose. */
  const message = isMessage(input)
  const productNeeded = hasEmail && needsProduct(input)
  /** Picked in the planner's Info step: named here, not asked again. */
  const pickedBefore =
    !changing &&
    input.mode === 'sequence' &&
    !resume &&
    seed?.productIds?.length &&
    seed.productIds.every((id) => products.some((p) => p.id === id))
      ? products.filter((p) => input.productIds.includes(p.id))
      : null
  /** No product at all: the main button says what to do instead. */
  const missingProduct =
    productNeeded && options && !products.length
      ? () => setFix({ need: 'product', message: '', open: true })
      : undefined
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
  const referenceCheck =
    input.mode === 'steal' ||
    (input.mode === 'single' &&
      input.channel === 'email_design' &&
      !!input.reference)
  const journey = input.mode === 'steal' ? 'steal' : 'send'
  const stealJob = referenceCheck
    ? result?.jobs.find(({ kind }) => kind === 'reference')
    : null
  if (stealJob)
    return guided || row?.input.conversation ? (
      <ReferenceCampaignModal
        embedded
        campaignId={stealJob.id}
        appearance="campaigns"
        onReady={guided?.onReady}
        onClose={onDone}
      />
    ) : (
      <StealHandoff
        id={stealJob.id}
        journey={journey}
        steps={!guided}
        immediate={immediate}
        track={onStealQueued ? () => onStealQueued(stealJob.id) : undefined}
      />
    )
  /** GROS-ASK-003: a text email is shown written, in the chat. */
  const written =
    !!guided && input.mode === 'single' && input.channel === 'email_text'
  if (result && written)
    return (
      <section
        className="campaign-setup-body campaign-letter-done"
        aria-label="Campaign setup complete"
      >
        <p role="status">
          {input.letter
            ? 'Done. I am making exactly this email as a draft.'
            : 'Done. I am writing this email now, as a draft you have not read yet.'}{' '}
          Nothing is sent yet: open the calendar to check it and schedule it.
        </p>
        <button className="campaign-button" type="button" onClick={onDone}>
          Open calendar
        </button>
      </section>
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
  if (guided?.autoBuild)
    return (
      <section className="campaign-setup-body" aria-label="Email generation">
        <p role="status">
          {error
            ? 'Generation could not finish. Your brief and selections are saved.'
            : `I'm building your ${input.title} email using ${selectedDesign?.subject ?? 'the selected design'}.`}
        </p>
        <GenerationSteps status="Starting generation" failed={!!error} />
        {fix ? (
          <SetupFix
            {...fix}
            input={input}
            products={products}
            saved={!!row}
            change={change}
            onClose={() => setFix({ ...fix, open: false })}
          />
        ) : null}
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button
              type="button"
              className="campaign-button"
              disabled={held}
              aria-busy={busy}
              onClick={() => void save(true, 'scheduled')}
            >
              Retry generation
            </button>
            <button
              type="button"
              className="campaign-text-button"
              disabled={busy}
              onClick={guided.toDesigns}
            >
              Edit campaign choices
            </button>
          </>
        ) : null}
      </section>
    )
  return (
    <section className="campaign-setup-body" aria-label="Campaign setup">
      {error ? (
        <p role="alert" className="campaign-modal-error">
          {error}
        </p>
      ) : null}
      {busy ? (
        // Saving shows in the pressed button; the words are only read out.
        <p role="status" className={options ? 'sr-only' : undefined}>
          {options ? 'Saving your campaign…' : 'Reading your brand…'}
        </p>
      ) : null}
      {fix ? (
        // Kept while closed, so the cursor goes back where it was.
        <SetupFix
          {...fix}
          input={input}
          products={products}
          saved={saved && !!row}
          change={change}
          onClose={() => setFix({ ...fix, open: false })}
        />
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
          <div className="campaign-setup-actions campaign-modal-footer">
            <CreditNote
              emails={
                preview.messages.filter((m) => m.channel === 'email_design')
                  .length
              }
            />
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
              disabled={held}
              {...working('build')}
              onClick={() => void build()}
            >
              Create drafts
            </button>
          </div>
        </>
      ) : options && referenceCheck && !guided?.autoBuild ? (
        <StealCheck
          journey={journey}
          input={input}
          products={products}
          options={options}
          reference={selectedDesign}
          change={change}
          onMade={addSegment}
          steps={!guided}
          onBack={guided ? guided.toDesigns : onBack}
          chat={guided ? undefined : editChat?.(input)}
          disabled={held}
          busy={busy}
          occurrence={!!ambiguous}
          missingProduct={missingProduct}
          build={(intent) => void save(true, intent)}
        />
      ) : options && guided && written ? (
        <LetterCheck
          input={input}
          options={options}
          today={today}
          held={held}
          busy={busy}
          start={groupWords}
          rewrite={guided.rewrite}
          onRewrite={guided.onRewrite}
          change={change}
          onMade={addSegment}
          toDesigns={guided.toDesigns}
          create={() => void save(true, 'letter')}
          note={<CreditNote emails={1} />}
        />
      ) : options && input.mode !== 'sequence' ? (
        <form
          className="campaign-compact-setup"
          onSubmit={(event) => {
            event.preventDefault()
            void save(true)
          }}
        >
          {input.mode === 'single' && seed?.brief && onBack && !guided ? (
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
          <fieldset disabled={held}>
            <div className="campaign-compact-setup-content">
              <div className="campaign-compact-fields">
                <label className="campaign-compact-row">
                  <span>What</span>
                  <textarea
                    rows={1}
                    maxLength={briefLimit}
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
                {hasEmail ? (
                  <div className="campaign-compact-row">
                    <span>Who</span>
                    <SegmentSelect
                      label="Who"
                      required
                      segments={options.audiences}
                      value={input.audience}
                      empty="Choose an engaged audience"
                      start={groupWords}
                      choose={(audience) => change({ audience })}
                      onMade={addSegment}
                    />
                  </div>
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
                {hasEmail &&
                group &&
                !opening.audience?.segmentId &&
                !input.audience ? (
                  <p>
                    {group} is not a segment in Klaviyo yet. Choose who gets
                    this email.
                  </p>
                ) : null}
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
                {input.mode === 'single' && !guided ? (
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
                  open={productNeeded && !input.productIds.length}
                >
                  <summary>
                    {hasEmail && !message
                      ? 'Products and campaign details'
                      : 'Campaign details'}
                  </summary>
                  {hasEmail && !message ? (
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
                        <p>
                          {products.length
                            ? 'No matching products'
                            : 'No product ready to show yet'}
                        </p>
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
                  {guided ? null : (
                    <label>
                      Title
                      <input
                        value={input.title}
                        required
                        maxLength={120}
                        onChange={(e) => change({ title: e.target.value })}
                      />
                    </label>
                  )}
                  {message ? null : (
                    <label>
                      Offer
                      <select
                        value={input.offerCode ?? ''}
                        onChange={(event) =>
                          change({ offerCode: event.target.value || null })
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
                  )}
                  {guided ? null : (
                    <button
                      type="button"
                      className="campaign-text-button"
                      onClick={() => void save(false)}
                    >
                      Save draft
                    </button>
                  )}
                </details>
              </div>
            </div>
            <div className="campaign-compact-footer campaign-modal-footer">
              <span role="status">
                {saved && !guided ? (
                  'Draft saved'
                ) : (
                  <CreditNote emails={hasEmail ? 1 : 0}>
                    Review your message before creating a draft.
                  </CreditNote>
                )}
              </span>
              <button
                type={missingProduct ? 'button' : 'submit'}
                className="campaign-button"
                {...working('save')}
                onClick={missingProduct}
                disabled={
                  !missingProduct &&
                  hasEmail &&
                  ((productNeeded && !input.productIds.length) ||
                    !input.audience)
                }
              >
                Set it up
              </button>
            </div>
          </fieldset>
        </form>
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
                <div className="campaign-setup-who">
                  Who
                  <SegmentSelect
                    label="Who"
                    className="campaign-input"
                    required
                    segments={options.audiences}
                    value={input.audience}
                    empty="Choose an audience"
                    start={groupWords}
                    choose={(audience) => change({ audience })}
                    onMade={addSegment}
                  />
                </div>
              ) : (
                <p>
                  Choose an opted-in SMS segment when you prepare this draft in
                  Klaviyo.
                </p>
              )}
              {message ? null : (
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
              )}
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
                maxLength={briefLimit}
                rows={3}
                value={input.brief}
                onChange={(e) => change({ brief: e.target.value })}
              />
            </label>
            {message ? null : pickedBefore ? (
              <p className="campaign-setup-picked">
                Products: {pickedBefore.map((p) => p.title).join(', ')}
                <button
                  type="button"
                  className="campaign-text-button"
                  onClick={() => setChanging(true)}
                >
                  Change
                </button>
              </p>
            ) : (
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
            )}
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
                        {input.references[String(index)] &&
                        !references.some(
                          (r) => r.id === input.references[String(index)]
                        ) ? (
                          <option value={input.references[String(index)]}>
                            The design you chose
                          </option>
                        ) : null}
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
            {hasEmail && !options.audiences.length ? (
              <p role="alert">
                Refresh Klaviyo history and verify an engaged audience before
                creating a campaign.
              </p>
            ) : null}
            <div className="campaign-setup-actions campaign-modal-footer">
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
                {...working('draft')}
                onClick={() => void save(false)}
              >
                Save draft
              </button>
              <span role="status">{saved ? 'Saved' : ''}</span>
              <button
                className="campaign-button"
                type={missingProduct ? 'button' : 'submit'}
                {...working('review')}
                onClick={missingProduct}
                disabled={
                  !missingProduct &&
                  hasEmail &&
                  ((productNeeded && !input.productIds.length) ||
                    !input.audience)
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
