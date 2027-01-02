/* Full email captures keep their exact dimensions and private signed URLs. */
/* eslint-disable @next/next/no-img-element */
'use client'
import { usePressed } from '@/components/ui/use-pressed'
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useEffectEvent,
  type ReactNode
} from 'react'
import {
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  Link2,
  Monitor,
  Pencil,
  Smartphone,
  X
} from 'lucide-react'
import { createPortal } from 'react-dom'
import type { Route } from 'next'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { grosRoot } from '@/components/gros/font'
import type { ReferenceCampaignView } from './campaign-actions'
import { localTimeCandidates } from '@/lib/local-time'
import { runStealSkill, stealClaudeUrl } from '@/features/client-design/skill'
import { SegmentSelect } from '@/features/segments/segment-select'
import { useMadeSegments } from '@/features/segments/segment-maker'
import { GenerationSteps } from '@/features/campaign-workspace/generation-steps'
import { StealSteps } from '@/features/campaign-workspace/steal-flow'
import { AddedSections, SectionEditor } from './section-editor'
import { CampaignCopyEditor } from './copy-editor'
import {
  campaignEditSchema,
  campaignIsActive,
  type CampaignEdits
} from './campaign-contract'
import {
  DesignConversation,
  type DesignRevisionReply
} from './design-conversation'
import { applyDraftRevision } from './draft-revision'
import { DeliveryView, type DeliveryStage } from './delivery-view'
import './campaign-modal.css'

const subscribeClient = () => () => {}
const clientSnapshot = () => true
const serverSnapshot = () => false

function destinationLabel(from: string, labels: string[] | undefined) {
  if (labels?.length) return labels.join(' · ')
  try {
    const url = new URL(from)
    if (url.pathname === '/') return 'Store homepage'
    const part = decodeURIComponent(
      url.pathname.split('/').filter(Boolean).at(-1) ?? ''
    )
    return part.replace(/[-_]+/g, ' ') || 'Store page'
  } catch {
    return 'Store page'
  }
}

/** Link inspection stays outside the sandbox. Never turn a typed foreign,
 * credential-bearing or non-HTTPS destination into an actionable link. */
function reviewDestination(from: string, to: string) {
  try {
    const original = new URL(from),
      destination = new URL(to)
    const host = (url: URL) => url.hostname.replace(/^www\./, '')
    return original.protocol === 'https:' &&
      destination.protocol === 'https:' &&
      !original.username &&
      !original.password &&
      !destination.username &&
      !destination.password &&
      (!original.port || original.port === '443') &&
      (!destination.port || destination.port === '443') &&
      host(original) === host(destination)
      ? destination.href
      : null
  } catch {
    return null
  }
}

function HtmlCampaignPreview({
  html,
  phone,
  title
}: {
  html: string
  phone: boolean
  title?: string
}) {
  const host = useRef<HTMLDivElement>(null)
  const [available, setAvailable] = useState(600)
  useEffect(() => {
    const el = host.current
    if (!el) return
    const measure = () => {
      const width = el.getBoundingClientRect().width
      if (width > 0) setAvailable(width)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const width = phone ? 375 : 600
  const scale = Math.min(1, available / width)
  return (
    <div className="reference-html-preview" ref={host}>
      <div
        className="reference-html-viewport"
        style={{ width: Math.min(available, width) }}
      >
        <iframe
          title={title ?? (phone ? 'Your phone email HTML' : 'Your email HTML')}
          srcDoc={html}
          sandbox=""
          referrerPolicy="no-referrer"
          style={{
            width,
            height: `${100 / scale}%`,
            transform: `scale(${scale})`
          }}
        />
      </div>
    </div>
  )
}

type Reply = { campaign: ReferenceCampaignView } | { error: string }
type CopySuggestion = { suggestion: string } | { error: string }
export function campaignRequest(
  op: 'suggest-copy',
  input: unknown
): Promise<CopySuggestion>
export function campaignRequest(
  op: 'revise-draft',
  input: unknown
): Promise<DesignRevisionReply>
export function campaignRequest(op: string, input: unknown): Promise<Reply>
export async function campaignRequest(
  op: string,
  input: unknown
): Promise<Reply | CopySuggestion | DesignRevisionReply> {
  const response = await fetch('/api/v1/reference-campaigns', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ op, input })
  })
  if (!response.ok)
    throw Object.assign(
      new Error(
        'The campaign request could not finish. Your saved design is safe.'
      ),
      { retryable: response.status === 429 || response.status >= 500 }
    )
  return response.json() as Promise<
    Reply | CopySuggestion | DesignRevisionReply
  >
}
const initialEdits: CampaignEdits = {
  subject: '',
  preview: '',
  links: [],
  date: '',
  time: '10:00',
  audience: ''
}
export function ReferenceCampaignModal({
  referenceId,
  campaignId,
  onClose,
  onSwap,
  appearance,
  embedded = false,
  onReady
}: {
  referenceId?: string
  campaignId?: string
  onClose: () => void
  onSwap?: (edits: CampaignEdits, reference?: string) => void
  appearance?: 'campaigns'
  /** Reuse the saved job and editor inside Send an email, without another dialog. */
  embedded?: boolean
  onReady?: () => void
}) {
  const mounted = useSyncExternalStore(
    subscribeClient,
    clientSnapshot,
    serverSnapshot
  )
  const portalHost = mounted ? document.body : null
  const dialog = useRef<HTMLDialogElement>(null)
  const request = useRef<string | null>(null)
  const hydrated = useRef(false)
  const draftCache = useRef<string | null>(null)
  const [data, setData] = useState<ReferenceCampaignView | null>(null)
  const notifyReady = useEffectEvent(() => onReady?.())
  const [edits, setEdits] = useState<CampaignEdits>(initialEdits)
  const [statusError, setStatusError] = useState('')
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [brokenImage, setBrokenImage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false),
    [reviewRevision, setReviewRevision] = useState<number | null>(null),
    [selectedPhone, setPhone] = useState(false)
  // Once a push is queued the revision stays, so the state decides too.
  const review =
    data?.state === 'ready' &&
    reviewRevision !== null &&
    data.revision === reviewRevision
  const [attempt, setAttempt] = useState(0)
  const [downloading, setDownloading] = useState(false)
  const working = usePressed(busy)
  const [sectionOpen, setSectionOpen] = useState(false)
  useEffect(() => {
    const el = dialog.current
    if (!el) return
    const origin = document.activeElement as HTMLElement | null
    el.showModal()
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      el.close()
      document.body.style.overflow = before
      origin?.focus()
    }
  }, [portalHost])
  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let droppedReads = 0
    const accept = (next: ReferenceCampaignView) => {
      if (cancelled) return
      droppedReads = 0
      setStatusError('')
      setData((current) =>
        current?.id === next.id && current.revision > next.revision
          ? current
          : next
      )
      if (next.state === 'ready') notifyReady()
      // A Claude draft can still be replaced until the owner accepts it, so its
      // text keeps following the saved version.
      const replaceable = !!next.canAcceptDraft && campaignIsActive(next.state)
      const settled = !!next.ready && !replaceable
      // Claude took the draft back: its next version brings its own text.
      if (replaceable) hydrated.current = false
      if (!draftCache.current) {
        draftCache.current = `gros-reference-edits:${next.id}`
        try {
          const stored = sessionStorage.getItem(draftCache.current)
          if (!stored) setEdits(next.edits)
          if (stored) {
            const { draftKey, ...saved } = JSON.parse(
              stored
            ) as CampaignEdits & { draftKey?: string }
            // Text typed on an earlier design does not fit this one.
            const fits = !next.ready || !draftKey || draftKey === next.draftKey
            const restored = fits
              ? saved
              : {
                  ...next.edits,
                  date: saved.date,
                  time: saved.time,
                  audience: saved.audience
                }
            setEdits(
              next.ready
                ? {
                    ...next.edits,
                    ...restored,
                    subject: restored.subject || next.edits.subject,
                    preview: restored.preview ?? next.edits.preview,
                    links: restored.links?.length
                      ? restored.links
                      : next.edits.links
                  }
                : restored
            )
            if (settled) hydrated.current = true
          }
        } catch {
          /* A blocked browser store never blocks campaign creation. */
        }
      }
      if (next.ready && !hydrated.current) {
        hydrated.current = settled
        setEdits((current) => ({
          ...next.edits,
          date: current.date || next.edits.date,
          time: current.time === '10:00' ? next.edits.time : current.time,
          audience: current.audience || next.edits.audience,
          occurrence: current.occurrence ?? next.edits.occurrence
        }))
      }
      if (campaignIsActive(next.state))
        timer = setTimeout(() => void poll(next.id), 2500)
      else if (next.state === 'ready')
        timer = setTimeout(() => void poll(next.id), 240000)
    }
    async function poll(id: string) {
      try {
        const result = await campaignRequest('read', id)
        if (cancelled) return
        if ('error' in result) setStatusError(result.error)
        else accept(result.campaign)
      } catch (e) {
        if (cancelled) return
        const transient =
          e instanceof TypeError ||
          e instanceof SyntaxError ||
          (e instanceof Error && 'retryable' in e && e.retryable === true)
        const delay = transient
          ? [2500, 5000, 10000][droppedReads++]
          : undefined
        setStatusError(
          delay === undefined
            ? 'Could not refresh the design status.'
            : 'Connection lost. Rechecking design status…'
        )
        if (delay !== undefined) timer = setTimeout(() => void poll(id), delay)
      }
    }
    async function start() {
      setError('')
      setStatusError('')
      try {
        if (campaignId) {
          await poll(campaignId)
          return
        }
        if (!referenceId) throw new Error('Choose a design from Competitors.')
        if (!request.current) {
          const key = `gros-reference-request:${referenceId}`
          try {
            request.current = sessionStorage.getItem(key) ?? crypto.randomUUID()
            sessionStorage.setItem(key, request.current)
          } catch {
            request.current = crypto.randomUUID()
          }
        }
        const result = await campaignRequest('start', {
          reference: referenceId,
          request: request.current
        })
        if (cancelled) return
        if ('error' in result) setError(result.error)
        else accept(result.campaign)
      } catch (e) {
        if (!cancelled)
          setError(
            e instanceof Error ? e.message : 'The design could not start.'
          )
      }
    }
    void start()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [referenceId, campaignId, attempt])
  function change<K extends keyof CampaignEdits>(
    key: K,
    value: CampaignEdits[K]
  ) {
    setEdits((e) => {
      const updated = { ...e, [key]: value }
      if (draftCache.current)
        try {
          sessionStorage.setItem(
            draftCache.current,
            JSON.stringify(
              data?.canAcceptDraft && campaignIsActive(data.state)
                ? // Its text and links can still change before it is accepted.
                  {
                    ...updated,
                    subject: '',
                    preview: undefined,
                    links: [],
                    copy: undefined,
                    sections: undefined
                  }
                : { ...updated, draftKey: data?.draftKey }
            )
          )
        } catch {}
      return updated
    })
    setReviewRevision(null)
    setNotice('')
  }
  const active = data ? campaignIsActive(data.state) : true
  // A finished Claude draft with open points is the owner's to use. The first
  // change or approval accepts it.
  const held = !!data?.canAcceptDraft && data.state === 'failed'
  const ready = data?.state === 'ready' || held
  const locked =
    !!data &&
    ['pushing', 'scheduling', 'scheduled', 'pulling_back', 'unknown'].includes(
      data.state
    )
  const copyLocked =
    !data?.ready || (!!data.canAcceptDraft && !held) || locked || busy
  async function takeDraft(): Promise<ReferenceCampaignView | string> {
    if (!data) return 'Open the email first.'
    if (!data.canAcceptDraft) return data
    const r = await campaignRequest('accept', {
      id: data.id,
      revision: data.revision
    })
    if ('error' in r) return r.error
    // What the owner already typed stays; only the saved version moved on.
    hydrated.current = true
    if (draftCache.current)
      try {
        sessionStorage.setItem(
          draftCache.current,
          JSON.stringify({ ...edits, draftKey: r.campaign.draftKey })
        )
      } catch {}
    setData(r.campaign)
    return r.campaign
  }
  async function save(schedule = false, next = edits) {
    if (!data) return false
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const draft = await takeDraft()
      if (typeof draft === 'string') {
        setError(draft)
        return false
      }
      const r = await campaignRequest('save', {
        id: draft.id,
        revision: draft.revision,
        edits: next
      })
      if ('error' in r) {
        setError(r.error)
        return false
      }
      setData(r.campaign)
      setEdits(r.campaign.edits)
      if (draftCache.current) {
        try {
          sessionStorage.removeItem(draftCache.current)
        } catch {}
      }
      if (schedule) setReviewRevision(r.campaign.revision)
      else setNotice('Draft saved')
      return true
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Your edits could not be saved. They are still here.'
      )
      return false
    } finally {
      setBusy(false)
    }
  }
  async function schedule() {
    if (
      !data ||
      busy ||
      reviewRevision === null ||
      data.revision !== reviewRevision
    )
      return
    setBusy(true)
    setError('')
    try {
      const r = await campaignRequest('schedule', {
        id: data.id,
        revision: reviewRevision,
        confirmed: true
      })
      if ('error' in r) {
        setError(r.error)
        return
      }
      setData(r.campaign)
      setReviewRevision(null)
      setAttempt((a) => a + 1)
    } catch (e) {
      // The answer can be lost after the campaign was queued: look first.
      const read = await campaignRequest('read', data.id).catch(() => null)
      if (read && !('error' in read) && read.campaign.state !== 'ready') {
        setData(read.campaign)
        setReviewRevision(null)
        setAttempt((a) => a + 1)
        return
      }
      setError(
        e instanceof Error
          ? e.message
          : 'The request could not be confirmed. Check the saved campaign before trying again.'
      )
    } finally {
      setBusy(false)
    }
  }
  async function pullback() {
    if (!data || busy) return
    setBusy(true)
    setError('')
    try {
      const r = await campaignRequest('pullback', {
        id: data.id,
        revision: data.revision,
        confirmed: true
      })
      if ('error' in r) {
        setError(r.error)
        return
      }
      setData(r.campaign)
      setAttempt((a) => a + 1)
    } catch {
      setError(
        'The pullback status could not be checked. Your campaign remains locked.'
      )
    } finally {
      setBusy(false)
    }
  }
  async function download() {
    if (!data) return
    setDownloading(true)
    setError('')
    try {
      const response = await fetch('/api/v1/reference-campaigns', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          op: 'download',
          input: {
            id: data.id,
            ...(!data.mobileOnly && campaignEditSchema.safeParse(edits).success
              ? { edits }
              : {})
          }
        })
      })
      if (!response.ok) throw new Error()
      const r = (await response.json()) as
        { download: { html: string; filename: string } } | { error: string }
      if ('error' in r) {
        setError(r.error)
        return
      }
      const url = URL.createObjectURL(
        new Blob([r.download.html], { type: 'text/html;charset=utf-8' })
      )
      const link = document.createElement('a')
      link.href = url
      link.download = r.download.filename
      document.body.append(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
      setError('The email could not be downloaded. Try again.')
    } finally {
      setDownloading(false)
    }
  }
  const state = data?.state
  const phone = data?.mobileOnly === true || selectedPhone
  const campaignArtboard = appearance === 'campaigns'
  const { segments: audiences, add: addSegment } = useMadeSegments(
    data?.audiences ?? []
  )
  const eligibleAudience = audiences.find(({ id }) => id === edits.audience)
  const plannedAudience =
    data?.plannedAudience?.id === edits.audience ? data.plannedAudience : null
  const canDownload = !!data?.ready && !active
  const steps = data?.clientClaudeJobId
    ? [
        {
          label: 'Picked up by Claude',
          done: !data.progress.startsWith('Waiting for your Claude')
        },
        { label: 'Designing the email', done: !!data.ready },
        {
          label: 'GROS checks and preview',
          done: !!data.ready
        },
        { label: 'Ready to approve', done: !!data.ready }
      ]
    : [
        { label: 'Capture reference', done: !!data?.reference.image },
        {
          label: data?.clientClaudeJobId
            ? 'Design in Claude'
            : 'Apply your brand',
          done: !!data?.ready
        },
        {
          label: data?.mobileOnly ? 'Render phone preview' : 'Render previews',
          done: !!data?.phone && (!!data?.image || data?.mobileOnly === true)
        }
      ]
  const resultImage = phone ? data?.phone : data?.image
  const ambiguous =
    !!data &&
    !!edits.date &&
    localTimeCandidates(`${edits.date}T${edits.time}`, data.timezone).length > 1
  // A picture that does not open never leaves an empty third of the window.
  const originalImage =
    data?.reference.image !== brokenImage ? data?.reference.image : null
  const noOriginal = !!data && !originalImage && !data.reference.html
  const designPreview =
    data?.html && !(data.mobileOnly && resultImage && !data.hasDesignEdits) ? (
      <HtmlCampaignPreview html={data.html} phone={phone} />
    ) : resultImage ? (
      <img
        src={resultImage}
        alt={
          phone
            ? 'Your rendered phone email design'
            : 'Your rendered brand email design'
        }
      />
    ) : null
  const problem =
    error ||
    statusError ||
    (data?.error && !data.canAcceptDraft) ||
    (embedded && data?.state === 'failed') ? (
      <div role="alert" className="reference-error">
        <p>
          {error ||
            statusError ||
            data?.error ||
            'Generation could not finish. Your saved draft is still available.'}
        </p>
        {data?.clonePlanGates?.length ? (
          <ul aria-label="Design gate failures">
            {data.clonePlanGates.map((gate, index) => (
              <li key={gate.gate + ':' + index}>
                <strong>{gate.gate}</strong>
                {gate.sectionIds.length
                  ? ' · ' + gate.sectionIds.join(', ')
                  : ''}
                : {gate.reason}
              </li>
            ))}
          </ul>
        ) : null}
        {data?.state === 'ready' &&
        data.unverified &&
        data.clientClaudeJobId ? (
          <a
            href={stealClaudeUrl(data.clientClaudeJobId)}
            target="_blank"
            rel="noreferrer"
          >
            Open in Claude
          </a>
        ) : null}
        {!data || statusError || (active && !data.canAcceptDraft) ? (
          <button type="button" onClick={() => setAttempt((a) => a + 1)}>
            Retry status
          </button>
        ) : data?.canRetryGeneration ? (
          <button
            type="button"
            disabled={busy}
            {...working('retry')}
            onClick={async () => {
              if (!data) return
              setBusy(true)
              try {
                const r = await campaignRequest('retry', {
                  id: data.id,
                  revision: data.revision,
                  ...(state === 'unknown' ? { confirmNewAttempt: true } : {})
                })
                if ('error' in r) setError(r.error)
                else {
                  setError('')
                  setData(r.campaign)
                  setAttempt((a) => a + 1)
                }
              } catch {
                setError(
                  'The retry could not start. Reopen this saved campaign.'
                )
              } finally {
                setBusy(false)
              }
            }}
          >
            {state === 'unknown'
              ? 'Try again · uses GROS credits'
              : embedded
                ? 'Retry generation'
                : 'Retry design'}
          </button>
        ) : null}
      </div>
    ) : null
  if (!portalHost) return null
  if (embedded && !data)
    return (
      <section>
        <GenerationSteps
          status={statusError || error || 'Opening your saved generation'}
          failed={!!(statusError || error)}
        />
        {statusError || error ? (
          <button
            type="button"
            className="campaign-button"
            onClick={() => setAttempt((a) => a + 1)}
          >
            Retry status
          </button>
        ) : null}
      </section>
    )
  if (embedded && data && !data.ready)
    return (
      <section className="campaign-setup-body" aria-label="Email generation">
        <p>
          {data.state === 'failed' || data.state === 'unknown'
            ? 'Generation could not finish. Your campaign choices are saved.'
            : `I'm building your ${data.title ?? 'campaign'} email using ${data.reference.brand ? `${data.reference.brand} — ` : ''}${data.reference.title}.`}
        </p>
        <GenerationSteps
          status={data.progress}
          failed={data.state === 'failed' || data.state === 'unknown'}
        />
        {problem}
      </section>
    )
  const Frame = embedded ? 'section' : 'dialog'
  const present = (content: ReactNode) =>
    embedded ? content : createPortal(content, portalHost)
  const sectionEditor =
    ready && data && !locked ? (
      <SectionEditor
        key={data.id}
        locations={data.sectionLocations ?? []}
        sections={edits.sections ?? []}
        busy={busy}
        appearance={appearance}
        visible={campaignArtboard ? sectionOpen : undefined}
        onVisibleChange={campaignArtboard ? setSectionOpen : undefined}
        save={(sections) => save(false, { ...edits, sections })}
      />
    ) : null
  const campaignChat =
    ready && data ? (
      <details className="reference-links reference-brand-chat">
        <summary>Talk to GROS</summary>
        {data.copyFields?.length && !locked ? (
          <CampaignCopyEditor
            key={data.id}
            fields={data.copyFields}
            saved={edits.copy ?? []}
            busy={busy}
            suggest={async (position, instruction) => {
              const draft = await takeDraft()
              if (typeof draft === 'string') return { error: draft }
              return campaignRequest('suggest-copy', {
                id: draft.id,
                revision: draft.revision,
                position,
                instruction
              })
            }}
            save={(copy) => save(false, { ...edits, copy })}
          />
        ) : null}
        <div className="reference-section-item">
          {[
            ['Shorter copy', 'shorten'],
            ['Swap a product', 'product'],
            ['Change the button', 'button'],
            ['Open full chat', '']
          ].map(([label, edit]) => (
            <Link
              className="reference-secondary"
              key={label}
              href={
                `/gros?campaign=${data.id}${edit ? `&edit=${edit}` : ''}` as Route
              }
            >
              {label}
            </Link>
          ))}
        </div>
      </details>
    ) : null
  const downloadLabel = data?.mobileOnly
    ? data.unverified
      ? 'Download HTML'
      : 'Download verified HTML'
    : campaignArtboard
      ? 'Download'
      : 'Download email'
  const downloadButton = canDownload ? (
    <button
      type="button"
      className="reference-download"
      onClick={() => void download()}
      disabled={downloading}
      aria-busy={downloading}
      aria-label={downloadLabel}
      title={downloadLabel}
    >
      <Download size={16} />
      {!campaignArtboard ? downloadLabel : null}
    </button>
  ) : null
  const figmaLink = data?.figmaUrl ? (
    <a
      className="reference-back"
      href={data.figmaUrl}
      target="_blank"
      rel="noreferrer"
    >
      Open in Figma
    </a>
  ) : null
  const copyFields = (
    <>
      <label>
        Subject line
        <input
          value={edits.subject}
          maxLength={120}
          disabled={copyLocked}
          onChange={(e) => change('subject', e.target.value)}
          placeholder="Written for your brand"
        />
      </label>
      <label>
        Preview text
        <textarea
          aria-label="Preview text"
          value={edits.preview}
          rows={2}
          maxLength={200}
          disabled={copyLocked}
          onChange={(e) => change('preview', e.target.value)}
          placeholder="The text beside your subject line"
        />
      </label>
      <details className="reference-links">
        <summary>
          <Link2 size={16} />
          Links attached <span>{edits.links.length || ''}</span>
        </summary>
        {edits.links.map((link, index) => {
          const label = destinationLabel(
            link.from,
            data?.linkContexts?.[link.from]
          )
          const href = reviewDestination(link.from, link.to)
          return (
            <div className="reference-link" key={link.from}>
              <label>
                <span title={label}>{label}</span>
                <input
                  type="url"
                  aria-label={label}
                  value={link.to}
                  disabled={copyLocked}
                  onChange={(e) =>
                    change(
                      'links',
                      edits.links.map((l, i) =>
                        i === index ? { ...l, to: e.target.value } : l
                      )
                    )
                  }
                />
              </label>
              {href ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open ${label}`}
                >
                  <ExternalLink size={15} />
                </a>
              ) : null}
            </div>
          )
        })}
        {!edits.links.length ? (
          <p>Product and button links appear with your design.</p>
        ) : null}
      </details>
    </>
  )
  const timingFields = (
    <>
      <div className="reference-date-time">
        <label>
          Date
          <input
            type="date"
            value={edits.date}
            disabled={locked || busy}
            onChange={(e) => change('date', e.target.value)}
          />
        </label>
        <label>
          Time
          <input
            type="time"
            value={edits.time}
            disabled={locked || busy}
            onChange={(e) => change('time', e.target.value)}
          />
        </label>
      </div>
      {ambiguous ? (
        <label>
          Time occurrence
          <select
            value={edits.occurrence ?? ''}
            disabled={locked || busy}
            onChange={(e) =>
              change('occurrence', e.target.value as 'earlier' | 'later')
            }
          >
            <option value="">Choose which occurrence</option>
            <option value="earlier">First occurrence</option>
            <option value="later">Second occurrence</option>
          </select>
        </label>
      ) : null}
      <p className="reference-timezone">
        {data?.timezone ?? 'Your store timezone'}
      </p>
    </>
  )
  const audienceField = (
    <SegmentSelect
      label="Audience"
      segments={audiences}
      value={edits.audience}
      empty="Choose an engaged audience"
      disabled={locked || busy}
      choose={(id) => change('audience', id)}
      onMade={addSegment}
    >
      {plannedAudience && !eligibleAudience ? (
        <option value={plannedAudience.id} disabled>
          {plannedAudience.label}
        </option>
      ) : null}
    </SegmentSelect>
  )
  const previewControls = (
    <>
      {!data?.mobileOnly ? (
        <div className="reference-preview-controls" aria-label="Preview size">
          <button
            type="button"
            aria-label="Desktop preview"
            aria-pressed={!phone}
            onClick={() => setPhone(false)}
          >
            <Monitor size={16} />
          </button>
          <button
            type="button"
            aria-label="Phone preview"
            disabled={!data?.html && !data?.phone}
            aria-pressed={phone}
            onClick={() => setPhone(true)}
          >
            <Smartphone size={16} />
          </button>
        </div>
      ) : null}
    </>
  )
  const hasUnsavedEdits =
    !!data && JSON.stringify(edits) !== JSON.stringify(data.edits)
  const whenLabel = edits.date
    ? `${new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${edits.date}T12:00:00Z`))} · ${edits.time}`
    : 'Choose a send time'
  const schedulingNote =
    !data?.schedulingEnabled && ready ? (
      <p className="reference-muted">
        {data?.klaviyoLocked
          ? 'Scheduling is off: GROS is not allowed to change your Klaviyo yet.'
          : 'Klaviyo scheduling is unavailable for this draft.'}
      </p>
    ) : null
  const approvalActions = (
    <div className="reference-campaign-actions">
      <button
        className="reference-primary"
        type="button"
        disabled={
          !ready ||
          busy ||
          !edits.date ||
          !eligibleAudience ||
          !data?.schedulingEnabled
        }
        {...working('approve')}
        onClick={() => void save(true)}
      >
        {campaignArtboard ? 'Approve and schedule' : 'Review schedule'}
      </button>
      {(ready && (hasUnsavedEdits || embedded)) || !campaignArtboard ? (
        <button
          className="reference-secondary"
          type="button"
          disabled={!ready || busy}
          {...working('draft')}
          onClick={() => void save()}
        >
          Save draft
        </button>
      ) : null}
      {campaignArtboard ? null : schedulingNote}
    </div>
  )
  const claudeHelp =
    data?.clientClaudeJobId &&
    (!data.ready || (data.canAcceptDraft && !held)) ? (
      <div className="reference-claude-help">
        <a
          className="reference-secondary"
          href={stealClaudeUrl(data.clientClaudeJobId)}
          target="_blank"
          rel="noreferrer"
        >
          Open in Claude
        </a>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard
              .writeText(runStealSkill(data.clientClaudeJobId!))
              .then(() => setNotice('Claude prompt copied'))
              .catch(() =>
                setNotice('Open Claude setup to copy the task prompt')
              )
          }}
        >
          Copy prompt
        </button>
        <a href="/settings/claude">Setup</a>
      </div>
    ) : null
  const extras = (
    <>
      {data?.klaviyoUrl ? (
        <a
          href={data.klaviyoUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="reference-back"
        >
          Open in Klaviyo
        </a>
      ) : null}
      {notice ? (
        <p role="status" className="reference-saved">
          <Check size={16} />
          {notice}
        </p>
      ) : null}
      {!campaignArtboard || designPreview ? claudeHelp : null}
      {problem}
      {data?.canAcceptDraft && active ? (
        <p className="reference-muted">
          Claude may still be improving this draft. Using it now stops that
          work.
        </p>
      ) : null}
      {data?.canAcceptDraft && active ? (
        <button
          type="button"
          className="reference-secondary"
          {...working('accept')}
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              const r = await campaignRequest('accept', {
                id: data.id,
                revision: data.revision
              })
              if ('error' in r) setError(r.error)
              else {
                setError('')
                setData(r.campaign)
                setNotice('Draft accepted. You can edit it now.')
                setAttempt((a) => a + 1)
              }
            } catch {
              setError('The draft could not be accepted. Try again.')
            } finally {
              setBusy(false)
            }
          }}
        >
          Use this draft
        </button>
      ) : null}
      {data?.notes?.length ? (
        <ul className="reference-save-note" aria-label="Phone check notes">
          {data.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
    </>
  )
  const productParams = new URLSearchParams({ mode: 'single' })
  if (data?.reference.id) productParams.set('reference', data.reference.id)
  if (edits.date) productParams.set('date', edits.date)
  const chosenChat = data ? (
    <DesignConversation
      key={data.id}
      id={data.id}
      revision={data.revision}
      building={active && !locked}
      editable={ready && !locked}
      busy={busy}
      suggest={async (instruction, history) => {
        const draft = await takeDraft()
        if (typeof draft === 'string') return { error: draft }
        const r = await campaignRequest('revise-draft', {
          id: draft.id,
          revision: draft.revision,
          instruction,
          history
        })
        return 'error' in r ? r : { ...r, revision: draft.revision }
      }}
      apply={(revision) => save(false, applyDraftRevision(edits, revision))}
      changeProducts={
        onSwap && data.reference.id
          ? () => onSwap(edits, data.reference.id)
          : undefined
      }
      productHref={
        data.reference.id ? (`/plan?${productParams}` as Route) : undefined
      }
      addSection={() => {
        if (data.sectionLocations?.length) setSectionOpen(true)
        else setNotice('This design has no editable section positions.')
      }}
    />
  ) : null
  const stage: DeliveryStage | null = review
    ? 'review'
    : data?.delivery
      ? data.state === 'scheduled'
        ? 'scheduled'
        : data.state === 'pulling_back'
          ? 'returning'
          : data.state === 'unknown'
            ? 'check'
            : 'sending'
      : null
  if (data && stage)
    return present(
      <Frame
        ref={embedded ? undefined : dialog}
        className={grosRoot(
          `reference-campaign-modal reference-delivery ${embedded ? 'reference-campaign-embedded' : ''}`
        )}
        aria-labelledby="reference-delivery-title"
        onCancel={(e) => {
          e.preventDefault()
          onClose()
        }}
        onClick={(e) => {
          if (!embedded && e.target === e.currentTarget) onClose()
        }}
      >
        <DeliveryView
          stage={stage}
          campaign={data}
          design={designPreview}
          tools={
            <>
              {previewControls}
              {downloadButton}
            </>
          }
          // The reason the last approval stopped was shown before this step.
          problem={review && !error && !statusError ? null : problem}
          busy={busy}
          close={onClose}
          back={() => setReviewRevision(null)}
          schedule={() => void schedule()}
          pullBack={() => void pullback()}
        />
      </Frame>
    )
  if (embedded && data)
    return (
      <section
        className="reference-creation reference-campaign-embedded"
        aria-label="Generated email"
      >
        <h3>{data.title ?? 'Your email'}</h3>
        <div className="reference-creation-body">
          <div className="reference-creation-preview">{designPreview}</div>
          <section
            className="reference-creation-details"
            aria-label="Campaign settings"
          >
            <dl>
              <dt>Subject</dt>
              <dd>{edits.subject}</dd>
            </dl>
            <p>Preview text: {edits.preview || 'None'}</p>
            <div>Audience{audienceField}</div>
            {data.audienceRules ? (
              <>
                <p>{data.audienceRules.who.join(' and ')}</p>
                {data.audienceRules.not.length ? (
                  <p>Excludes: {data.audienceRules.not.join(' or ')}</p>
                ) : null}
              </>
            ) : null}
            <details>
              <summary>{whenLabel}</summary>
              {timingFields}
            </details>
            <p className="reference-timezone">{data.timezone}</p>
            {ready && !locked ? (
              <details>
                <summary>Edit</summary>
                {copyFields}
                {sectionEditor}
              </details>
            ) : null}
            <details>
              <summary>Change the design with GROS</summary>
              {chosenChat}
            </details>
            {data.state === 'failed' ? (
              <p role="alert">Failed step: {data.progress}</p>
            ) : null}
            {extras}
          </section>
        </div>
        <footer className="reference-creation-actions">
          {schedulingNote}
          {approvalActions}
          {downloadButton}
        </footer>
      </section>
    )
  return present(
    <Frame
      ref={embedded ? undefined : dialog}
      className={grosRoot(
        campaignArtboard
          ? `reference-campaign-modal reference-campaign-artboard ${embedded ? 'reference-campaign-embedded' : ''}`
          : 'reference-campaign-modal'
      )}
      aria-labelledby="reference-campaign-title"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (!embedded && e.target === e.currentTarget) onClose()
      }}
    >
      <div className="reference-campaign-shell">
        <header className="reference-campaign-header">
          <div>
            <h2 id="reference-campaign-title">
              {campaignArtboard
                ? !data
                  ? 'Opening your email'
                  : data.journey === 'send'
                    ? (data.title ?? 'Send an email')
                    : data.clientClaudeJobId && !data.ready
                      ? 'Building your email'
                      : data.journey === 'steal'
                        ? 'Your stolen email'
                        : (data.title ?? 'Your stolen email')
                : 'Make this design yours'}
            </h2>
            {!campaignArtboard ? (
              <p>{data?.reference.title ?? 'Opening your selected design…'}</p>
            ) : null}
          </div>
          {campaignArtboard && (data?.journey || data?.clientClaudeJobId) ? (
            <StealSteps
              journey={data.journey ?? 'steal'}
              stage={(data.ready ? 4 : 3) + (data.journey === 'send' ? 1 : 0)}
            />
          ) : null}
          <div className="reference-header-actions">
            {!campaignArtboard ? downloadButton : null}
            <button
              type="button"
              className="reference-icon-button"
              aria-label="Close campaign designer"
              onClick={onClose}
            >
              <X size={20} />
            </button>
          </div>
        </header>
        <div
          className="reference-campaign-body"
          data-single={campaignArtboard && noOriginal ? '' : undefined}
        >
          <section
            className="reference-source"
            aria-label="Selected design"
            hidden={campaignArtboard && noOriginal}
          >
            {!campaignArtboard ? <h3>Selected design</h3> : null}
            <div className="reference-design-scroll">
              {originalImage ? (
                <img
                  src={originalImage}
                  alt="Full selected reference design"
                  onError={() => setBrokenImage(originalImage)}
                />
              ) : data?.reference.html ? (
                <HtmlCampaignPreview
                  title="Selected reference email"
                  html={data.reference.html}
                  phone={false}
                />
              ) : (
                <p className="reference-preview-message">
                  {data ? 'Original not available' : 'Opening reference…'}
                </p>
              )}
            </div>
            {campaignArtboard ? (
              <div className="reference-artboard-caption">
                <strong>
                  {data?.reference.brand
                    ? `Stolen from ${data.reference.brand}`
                    : (data?.reference.title ?? 'Original design')}
                </strong>
                {data?.reference.date ? (
                  <p>
                    Sent{' '}
                    {new Intl.DateTimeFormat('en-US', {
                      month: 'short',
                      day: 'numeric',
                      timeZone: data.timezone
                    }).format(new Date(data.reference.date))}
                  </p>
                ) : null}
              </div>
            ) : null}
          </section>
          <section className="reference-result" aria-label="Your brand design">
            {!campaignArtboard ? (
              <div className="reference-result-heading">
                <h3>Your design</h3>
                {figmaLink}
                {previewControls}
              </div>
            ) : null}
            <div className="reference-design-frame">
              <div
                className="reference-design-scroll reference-brand-canvas"
                aria-busy={active && !data?.cloneBudgetPaused}
              >
                {designPreview ?? (
                  <div className="reference-render-state">
                    {!data?.cloneBudgetPaused ? (
                      <div className="reference-render-placeholder">
                        <div />
                        <div />
                        <div />
                      </div>
                    ) : null}
                    <p role="status">
                      {data?.progress ?? 'Opening your campaign…'}
                    </p>
                    <ol aria-label="Design progress">
                      {steps.map((step) => (
                        <li key={step.label} data-done={step.done}>
                          {step.done ? (
                            <Check size={16} />
                          ) : (
                            <span className="reference-step-dot" />
                          )}
                          {step.label}
                        </li>
                      ))}
                    </ol>
                    {campaignArtboard ? claudeHelp : null}
                  </div>
                )}
              </div>
              {campaignArtboard ? (
                <div className="reference-design-actions">
                  {sectionEditor}
                  {downloadButton}
                </div>
              ) : null}
            </div>
            <div className="reference-result-caption">
              {campaignArtboard ? (
                <>
                  {data?.ready ? (
                    <div className="reference-artboard-metadata">
                      <dl>
                        <dt>Subject</dt>
                        <dd>{edits.subject}</dd>
                      </dl>
                      {ready && !locked && !embedded ? (
                        <details className="reference-artboard-copy">
                          <summary aria-label="Edit subject, preview and links">
                            <Pencil size={15} aria-hidden="true" />
                            {embedded ? 'Edit' : null}
                          </summary>
                          <div className="reference-artboard-copy-fields">
                            {previewControls}
                            {copyFields}
                          </div>
                        </details>
                      ) : null}
                    </div>
                  ) : null}
                  {figmaLink}
                  {ready && !locked ? (
                    <AddedSections
                      sections={edits.sections ?? []}
                      busy={busy}
                      save={(sections) => save(false, { ...edits, sections })}
                    />
                  ) : null}
                </>
              ) : null}
              {(resultImage || data?.html) && active && !locked ? (
                <p className="reference-live-status" role="status">
                  {data?.progress}
                </p>
              ) : null}
            </div>
          </section>
          {campaignArtboard ? (
            <footer className="reference-artboard-footer">
              <div className="reference-artboard-notes">
                {locked && active ? (
                  <p role="status">{data?.progress}</p>
                ) : null}
                {schedulingNote}
                {extras}
              </div>
              <div className="reference-artboard-bar">
                <div className="reference-review-fields">
                  <div className="reference-who">
                    <span>Who</span>
                    {audienceField}
                  </div>
                  <div className="reference-review-when">
                    <span>When</span>
                    <details>
                      <summary>
                        <span>{whenLabel}</span>
                        <ChevronDown size={16} aria-hidden="true" />
                      </summary>
                      <div className="reference-review-timing">
                        {timingFields}
                      </div>
                    </details>
                  </div>
                </div>
                {approvalActions}
              </div>
            </footer>
          ) : null}
          <div className="reference-campaign-side">
            <section
              className="reference-campaign-settings"
              aria-label="Campaign settings"
            >
              {campaignArtboard ? (
                <>{chosenChat}</>
              ) : (
                <>
                  {copyFields}
                  {sectionEditor}
                  {ready && onSwap ? (
                    <button
                      type="button"
                      className="reference-secondary"
                      disabled={busy}
                      onClick={() => onSwap(edits)}
                    >
                      Swap design
                    </button>
                  ) : null}
                  {campaignChat}
                  <div className="reference-send-settings">
                    <h3>When do you want to send it?</h3>
                    {timingFields}
                  </div>
                  <div className="reference-who">
                    Audience
                    {audienceField}
                  </div>
                  {approvalActions}
                  {locked && active ? (
                    <p role="status" className="reference-live-status">
                      {data?.progress}
                    </p>
                  ) : null}
                </>
              )}
              {campaignArtboard ? null : extras}
              {ready && !campaignArtboard ? (
                <p className="reference-save-note">
                  Your design is saved. Save draft to keep your campaign edits.
                </p>
              ) : null}
            </section>
          </div>
        </div>
      </div>
    </Frame>
  )
}
