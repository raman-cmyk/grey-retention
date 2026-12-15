'use client'
import { useEffect, useState } from 'react'
import type { SmsDraft } from './sms-drafts'
import { setupCall } from './setup-client'
import { localDateTime } from '@/lib/local-time'
export function SmsDraftEditor({ setup }: { setup: string }) {
  const [drafts, setDrafts] = useState<SmsDraft[] | null>(null),
    [error, setError] = useState('')
  useEffect(() => {
    let live = true
    setupCall<{ drafts: SmsDraft[] }>({ op: 'smsDrafts', id: setup })
      .then((r) => {
        if (live) setDrafts(r.drafts)
      })
      .catch(() => {
        if (live)
          setError(
            'SMS drafts could not be read. Your saved plan is unchanged.'
          )
      })
    return () => {
      live = false
    }
  }, [setup])
  return (
    <section aria-label="SMS drafts">
      {error ? (
        <p role="alert">{error}</p>
      ) : drafts === null ? (
        <p role="status">Reading SMS drafts…</p>
      ) : drafts.length ? (
        drafts.map((d) => <SmsDraftFields key={d.id} initial={d} />)
      ) : (
        <p>No editable SMS drafts are available for this saved setup.</p>
      )}
    </section>
  )
}
function SmsDraftFields({ initial }: { initial: SmsDraft }) {
  const [draft, setDraft] = useState(initial),
    [body, setBody] = useState(initial.body),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [saved, setSaved] = useState(false)
  async function save() {
    setBusy(true)
    setError('')
    try {
      const r = await setupCall<{ draft: SmsDraft }>({
        op: 'saveSms',
        id: draft.id,
        revision: draft.revision,
        body,
        segment: draft.segment_id
      })
      setDraft(r.draft)
      setBody(r.draft.body)
      setSaved(true)
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'The SMS draft could not be saved.'
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <fieldset className="campaign-setup-fields" disabled={busy}>
      <legend>{draft.title}</legend>
      <p>
        {localDateTime(draft.send_at, draft.timezone).replace('T', ' ')} ·{' '}
        {draft.timezone} · Planned
      </p>
      <label>
        SMS copy
        <textarea
          className="campaign-input"
          value={body}
          maxLength={1000}
          rows={4}
          onChange={(e) => {
            setBody(e.target.value)
            setSaved(false)
          }}
        />
      </label>
      <span>{body.length}/1000 characters</span>
      {error ? <p role="alert">{error}</p> : null}
      <button
        className="campaign-text-button"
        type="button"
        onClick={() => void save()}
        disabled={busy || body === draft.body}
      >
        Save SMS draft
      </button>
      {saved ? <span role="status">Saved · unscheduled</span> : null}
    </fieldset>
  )
}
