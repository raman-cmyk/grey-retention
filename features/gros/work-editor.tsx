'use client'
import { usePressed } from '@/components/ui/use-pressed'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { Route } from 'next'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { AppPage } from '@/components/gros/nav'
import { MarkdownText } from './answer-body'
import { saveGrosWork, confirmGrosWork, grosWorkVersion } from './work-actions'
import { askAssistant } from './agent-action'
import type { WorkRecord } from './work-store'
import type { WorkProposal } from './work-contract'
import type { workPreview } from '@/features/campaign-workspace/work-preview'
import { ReplicaComparison } from '@/features/email-replica/comparison'

const control =
  'w-full rounded-lg border border-[var(--stone)] bg-white px-3 py-2.5 text-sm text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-[#24533d] disabled:bg-[var(--mist)]'
const button =
  'rounded-lg bg-[var(--forest)] px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-[var(--stone)]'
export function workResultHref(tool: string, id: string) {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) return null
  const base = 'https://www.klaviyo.com'
  if (tool === 'create_campaign') return `${base}/campaign/${id}/wizard`
  if (tool === 'create_flow') return `${base}/flow/${id}/edit`
  if (tool === 'create_or_update_segment') return `${base}/lists/${id}`
  if (tool === 'create_or_update_form') return `${base}/forms`
  if (
    tool === 'create_email_template' ||
    tool === 'create_or_update_dnd_email_template'
  )
    return `${base}/templates/landing`
  return null
}
export function WorkEditor({
  initial,
  preview,
  reference,
  owner,
  exportEnabled
}: {
  initial: WorkRecord
  preview?: ReturnType<typeof workPreview>
  reference?: { html: string | null; image: string | null } | null
  owner: boolean
  exportEnabled: boolean
}) {
  const router = useRouter()
  const [work, setWork] = useState(initial),
    [proposal, setProposal] = useState(initial.proposal)
  const [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false)
  const working = usePressed(busy)
  const [editing, setEditing] = useState(false)
  const [reviewed, setReviewed] = useState(false),
    [request, setRequest] = useState('')
  const [past, setPast] = useState<{
    revision: number
    proposal: WorkProposal
  } | null>(null)
  const active = ['queued', 'running'].includes(work.status)
  const editable =
    owner && ['draft', 'blocked'].includes(work.status) && !work.results.length
  const dirty = JSON.stringify(proposal) !== JSON.stringify(work.proposal)
  useEffect(() => {
    if (!active) return
    let disposed = false,
      timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      try {
        const r = await fetch(`/api/v1/gros/work/${work.id}`, {
          cache: 'no-store'
        })
        if (!r.ok) throw new Error('unavailable')
        const next = (await r.json()) as WorkRecord
        if (disposed) return
        setWork(next)
        if (next.canResume)
          await fetch(`/api/v1/gros/work/${work.id}`, { method: 'POST' })
        if (!['queued', 'running'].includes(next.status)) return
      } catch {
        if (!disposed) setError('Reconnecting to saved progress…')
      }
      if (!disposed) timer = setTimeout(poll, 3000)
    }
    void poll()
    return () => {
      disposed = true
      clearTimeout(timer)
    }
  }, [active, work.id])
  async function save(value = proposal) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const r = await saveGrosWork({
        id: work.id,
        revision: work.revision,
        proposal: value
      })
      if ('error' in r) setError(r.error ?? 'Your changes could not be saved.')
      else {
        setWork(r.work)
        setProposal(r.work.proposal)
        setReviewed(false)
        setPast(null)
        setMessage('Changes saved.')
        setEditing(false)
        router.refresh()
      }
    } catch {
      setError('Your changes could not be saved. They are still here.')
    } finally {
      setBusy(false)
    }
  }
  function download() {
    const blob = new Blob(
      [`# ${proposal.title}\n\n${proposal.summary}\n\n${proposal.content}`],
      { type: 'text/markdown;charset=utf-8' }
    )
    const url = URL.createObjectURL(blob),
      a = document.createElement('a')
    a.href = url
    a.download = `${proposal.kind}-draft.md`
    a.click()
    URL.revokeObjectURL(url)
  }
  return (
    <AppPage current="ask" title={work.proposal.title}>
      <div className="mx-auto w-full max-w-5xl space-y-7 text-[var(--ink)]">
        <nav className="flex flex-wrap gap-5 text-sm font-medium">
          <Link href={'/gros/work' as Route}>Saved work</Link>
          <Link href={`/gros?chat=${work.chat}` as Route}>
            Back to conversation
          </Link>
        </nav>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm text-[var(--stone)]">
              {proposal.kind} · Version {work.revision}
            </p>
            <h1 className="mt-2 text-3xl font-semibold">
              {work.proposal.title}
            </h1>
            <p className="mt-3 max-w-3xl leading-7">{work.proposal.summary}</p>
          </div>
          <button
            type="button"
            onClick={download}
            className="rounded-lg border border-[var(--stone)] px-4 py-2 text-sm font-semibold"
          >
            Download
          </button>
        </div>
        <p role="status" className="font-medium">
          {work.progress}
        </p>
        {editable ? (
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => setEditing(false)}
              aria-pressed={!editing}
              className="rounded-lg border border-[var(--stone)] px-4 py-2 text-sm font-semibold"
            >
              Preview
            </button>
            <button
              type="button"
              onClick={() => setEditing(true)}
              aria-pressed={editing}
              className="rounded-lg border border-[var(--stone)] px-4 py-2 text-sm font-semibold"
            >
              Edit
            </button>
          </div>
        ) : null}
        <div>
          <section aria-label="Work preview" hidden={editing}>
            <h2 className="mb-4 text-lg font-semibold">Preview</h2>
            {preview?.html && proposal.content === initial.proposal.content ? (
              <ReplicaComparison html={preview.html} reference={reference} />
            ) : (
              <MarkdownText text={proposal.content} />
            )}
          </section>
          <section
            aria-label="Edit saved work"
            hidden={!editing}
            className="space-y-4"
          >
            <h2 className="text-lg font-semibold">Edit</h2>
            <label className="block text-sm font-medium">
              Title
              <input
                className={`${control} mt-2`}
                value={proposal.title}
                maxLength={160}
                disabled={!editable || busy}
                onChange={(e) => {
                  setProposal({ ...proposal, title: e.target.value })
                  setReviewed(false)
                }}
              />
            </label>
            <label className="block text-sm font-medium">
              Summary
              <textarea
                className={`${control} mt-2`}
                value={proposal.summary}
                maxLength={600}
                disabled={!editable || busy}
                onChange={(e) => {
                  setProposal({ ...proposal, summary: e.target.value })
                  setReviewed(false)
                }}
              />
            </label>
            <label className="block text-sm font-medium">
              Content
              <textarea
                className={`${control} mt-2 min-h-80`}
                value={proposal.content}
                maxLength={16000}
                disabled={!editable || busy}
                onChange={(e) => {
                  setProposal({ ...proposal, content: e.target.value })
                  setReviewed(false)
                }}
              />
            </label>
            {editable ? (
              <button
                type="button"
                className={button}
                disabled={busy || !dirty}
                {...working('save')}
                onClick={() => void save()}
              >
                Save changes
              </button>
            ) : null}
          </section>
        </div>
        {proposal.steps.length > 0 ? (
          <section
            aria-label="Draft creation"
            className="space-y-4 border-t border-[var(--line)] pt-6"
          >
            <h2 className="text-lg font-semibold">Create in Klaviyo</h2>
            <p>
              The saved creation steps below define exactly what will be
              created. Editing the notes above does not change these inputs. Use
              Refine with GROS to update both.
            </p>
            <ol className="list-decimal space-y-4 pl-5">
              {proposal.steps.map((step, i) => (
                <li key={i}>
                  <p className="font-medium">{step.label}</p>
                  <details className="mt-2 text-sm">
                    <summary className="cursor-pointer">
                      Review exact draft inputs
                    </summary>
                    <label className="mt-3 block">
                      {step.tool}
                      <textarea
                        aria-label={`Draft inputs ${i + 1}`}
                        className={`${control} mt-2 min-h-44 font-mono text-xs`}
                        value={step.argumentsJson}
                        disabled={!editable || busy}
                        onChange={(e) => {
                          setProposal({
                            ...proposal,
                            steps: proposal.steps.map((s, j) =>
                              i === j
                                ? { ...s, argumentsJson: e.target.value }
                                : s
                            )
                          })
                          setReviewed(false)
                        }}
                      />
                    </label>
                  </details>
                </li>
              ))}
            </ol>
            {!exportEnabled ? (
              <p className="font-medium">
                Draft export is disabled by the server write lock. You can keep
                editing and downloading this work.
              </p>
            ) : null}
            {editable && exportEnabled ? (
              <>
                <label className="flex items-start gap-3 text-sm">
                  <input
                    type="checkbox"
                    checked={reviewed}
                    onChange={(e) => setReviewed(e.target.checked)}
                    disabled={dirty || busy}
                    className="mt-1 size-4 accent-[var(--forest)]"
                  />
                  Create only these reviewed drafts in my connected Klaviyo
                  account.
                </label>
                <button
                  className={button}
                  disabled={busy || dirty || !reviewed}
                  {...working('create')}
                  onClick={async () => {
                    setBusy(true)
                    setError('')
                    try {
                      const r = await confirmGrosWork({
                        id: work.id,
                        revision: work.revision,
                        confirmed: true
                      })
                      if ('error' in r)
                        setError(
                          r.error ?? 'This action could not be completed.'
                        )
                      else {
                        setWork({
                          ...work,
                          status: 'queued',
                          progress: 'Draft creation queued'
                        })
                        setReviewed(false)
                      }
                    } catch {
                      setError('Draft creation could not be queued.')
                    } finally {
                      setBusy(false)
                    }
                  }}
                >
                  Create drafts in Klaviyo
                </button>
              </>
            ) : null}
          </section>
        ) : null}
        {work.results.length ? (
          <section aria-label="Created drafts">
            <h2 className="mb-3 text-lg font-semibold">Results</h2>
            <ul className="space-y-3">
              {work.results.map((r) => (
                <li key={r.step}>
                  {r.note} ·{' '}
                  {r.verified
                    ? 'Read back and verified'
                    : 'Read-back not verified'}{' '}
                  ·{' '}
                  {workResultHref(r.tool, r.id) ? (
                    <a
                      href={workResultHref(r.tool, r.id)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium underline"
                    >
                      Open in Klaviyo
                    </a>
                  ) : (
                    <span>{r.id}</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <section
          aria-label="Refine work"
          className="space-y-3 border-t border-[var(--line)] pt-6"
        >
          <h2 className="text-lg font-semibold">Refine with GROS</h2>
          <label className="sr-only" htmlFor="refine-work">
            What should change?
          </label>
          <textarea
            id="refine-work"
            className={control}
            value={request}
            maxLength={3500}
            onChange={(e) => setRequest(e.target.value)}
            placeholder="What should change?"
            disabled={busy || active}
          />
          <button
            className={button}
            disabled={busy || active || !request.trim() || dirty}
            {...working('revise')}
            onClick={async () => {
              setBusy(true)
              setError('')
              try {
                const r = await askAssistant({
                  chat: work.chat,
                  campaign: null,
                  request: crypto.randomUUID(),
                  question: `Revise saved work ${work.id}, version ${work.revision}. Read its full content and creation steps first. Return the complete revised work. Requested change: ${request}`
                })
                if ('error' in r)
                  setError(r.error ?? 'This action could not be completed.')
                else router.push(`/gros?chat=${r.chat}` as Route)
              } catch {
                setError('Your revision request could not be sent.')
              } finally {
                setBusy(false)
              }
            }}
          >
            Revise in chat
          </button>
        </section>
        <details className="space-y-3">
          <summary className="cursor-pointer font-medium">
            Version history
          </summary>
          <ul className="space-y-2">
            {work.versions.map((v) => (
              <li key={v.revision}>
                <button
                  type="button"
                  className="text-sm underline"
                  onClick={async () => {
                    const r = await grosWorkVersion({
                      id: work.id,
                      revision: v.revision
                    })
                    if ('error' in r)
                      setError(r.error ?? 'This action could not be completed.')
                    else setPast({ revision: v.revision, proposal: r.proposal })
                  }}
                >
                  View version {v.revision}
                </button>
              </li>
            ))}
          </ul>
          {past ? (
            <div className="space-y-3">
              <h3 className="font-semibold">
                Version {past.revision}: {past.proposal.title}
              </h3>
              <MarkdownText text={past.proposal.content} />
              {editable && past.revision !== work.revision ? (
                <button
                  className={button}
                  disabled={busy}
                  {...working('restore')}
                  onClick={() => void save(past.proposal)}
                >
                  Restore as a new version
                </button>
              ) : null}
            </div>
          ) : null}
        </details>
        <p
          role="alert"
          className="text-sm font-medium text-[var(--signal-ink)]"
        >
          {error}
        </p>
        <p role="status" className="text-sm">
          {message}
          {dirty
            ? ' Save your changes before refining or creating drafts.'
            : ''}
        </p>
      </div>
    </AppPage>
  )
}
