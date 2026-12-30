'use client'
import { usePressed } from '@/components/ui/use-pressed'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { campaignWork } from './work-action'
import { saveGrosWork, confirmGrosWork } from '@/features/gros/work-actions'
import { CampaignPreview } from './preview'
import { ReplicaComparison } from '@/features/email-replica/comparison'

type Loaded = Exclude<
  Awaited<ReturnType<typeof campaignWork>>,
  { error: string }
>
export function InlineCampaignWork({ id }: { id: string }) {
  const router = useRouter()
  const [data, setData] = useState<Loaded | null>(null)
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const working = usePressed(busy)
  const [editing, setEditing] = useState(false),
    [content, setContent] = useState('')
  const [reviewed, setReviewed] = useState(false)
  useEffect(() => {
    let disposed = false
    let timer: ReturnType<typeof setTimeout>
    async function load() {
      try {
        const r = await campaignWork(id)
        if (disposed) return
        if ('error' in r) {
          setError(r.error ?? 'This draft could not be read.')
          return
        }
        setData(r)
        setError('')
        if (r.work.canResume)
          await fetch(`/api/v1/gros/work/${id}`, { method: 'POST' })
        if (['queued', 'running'].includes(r.work.status))
          timer = setTimeout(load, 3000)
      } catch {
        if (!disposed)
          setError(
            'Your saved work could not be read. Reopen the conversation to retry.'
          )
      }
    }
    void load()
    return () => {
      disposed = true
      clearTimeout(timer)
    }
  }, [id, busy])
  if (!data) return <p role="status">{error || 'Opening saved work…'}</p>
  const { work, preview } = data
  const active = ['queued', 'running'].includes(work.status)
  const editable =
    data.owner &&
    ['draft', 'blocked'].includes(work.status) &&
    !work.results.length
  return (
    <section
      className="campaign-chat-card"
      aria-label={`Saved work: ${work.proposal.title}`}
    >
      <div className="campaign-section-heading">
        <h3 className="type-heading">{work.proposal.title}</h3>
        <span className="campaign-status">Saved · v{work.revision}</span>
      </div>
      {preview?.html && data.reference ? (
        <ReplicaComparison html={preview.html} reference={data.reference} />
      ) : preview ? (
        <CampaignPreview
          title={preview.title}
          channel={preview.channel}
          html={preview.html}
          text={preview.text}
          large
        />
      ) : (
        <p>{work.proposal.summary}</p>
      )}
      {editing ? (
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            setError('')
            try {
              const r = await saveGrosWork({
                id,
                revision: work.revision,
                proposal: { ...work.proposal, content }
              })
              if ('error' in r)
                setError(r.error ?? 'Changes could not be saved.')
              else {
                setEditing(false)
                setReviewed(false)
                router.refresh()
              }
            } catch {
              setError('Changes could not be saved. Your edits are still here.')
            } finally {
              setBusy(false)
            }
          }}
        >
          <label>
            Campaign content
            <textarea
              className="campaign-input campaign-content-editor"
              value={content}
              maxLength={16000}
              onChange={(e) => setContent(e.target.value)}
            />
          </label>
          <button
            className="campaign-button"
            disabled={busy}
            {...working('save')}
          >
            Save changes
          </button>
          <button
            className="campaign-text-button"
            type="button"
            onClick={() => setEditing(false)}
          >
            Cancel
          </button>
        </form>
      ) : editable ? (
        <button
          className="campaign-text-button"
          onClick={() => {
            setContent(work.proposal.content)
            setEditing(true)
          }}
        >
          Edit saved content
        </button>
      ) : null}
      {work.proposal.steps.length ? (
        <>
          <details>
            <summary>Review draft creation</summary>
            <p>These exact saved inputs create new drafts in Klaviyo.</p>
            <ol>
              {work.proposal.steps.map((s, i) => (
                <li key={i}>
                  <strong>{s.label}</strong>
                  <pre className="campaign-code">{s.argumentsJson}</pre>
                </li>
              ))}
            </ol>
          </details>
          {editable ? (
            <>
              <label className="campaign-review">
                <input
                  type="checkbox"
                  checked={reviewed}
                  onChange={(e) => setReviewed(e.target.checked)}
                />
                I reviewed the saved draft inputs.
              </label>
              <button
                type="button"
                className="campaign-button"
                disabled={busy || editing || !reviewed || !data.exportEnabled}
                {...working('create')}
                onClick={async () => {
                  setBusy(true)
                  setError('')
                  try {
                    const r = await confirmGrosWork({
                      id,
                      revision: work.revision,
                      confirmed: true
                    })
                    if ('error' in r)
                      setError(r.error ?? 'Draft creation could not start.')
                    else router.refresh()
                  } catch {
                    setError(
                      'The request could not be confirmed. Check its saved status before retrying.'
                    )
                  } finally {
                    setBusy(false)
                  }
                }}
              >
                Create drafts in Klaviyo
              </button>
              {!data.exportEnabled ? (
                <p>
                  Draft export is disabled in this workspace. Your work is
                  saved.
                </p>
              ) : null}
            </>
          ) : null}
        </>
      ) : null}
      {active || work.status !== 'draft' ? (
        <p role="status">{work.progress}</p>
      ) : null}
      {work.results.length ? (
        <ul>
          {work.results.map((r, i) => (
            <li key={i}>
              {r.tool}: {r.note}
            </li>
          ))}
        </ul>
      ) : null}
      {error ? (
        <p role="alert" className="campaign-error">
          {error}
        </p>
      ) : null}
    </section>
  )
}
