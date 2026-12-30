'use client'
import { usePressed } from '@/components/ui/use-pressed'
import { useEffect, useState } from 'react'
import type { SmsDraft } from './sms-drafts'
import { SegmentMaker } from '@/features/segments/segment-maker'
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
    [segment, setSegment] = useState(initial.segment_id ?? ''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [saved, setSaved] = useState(false)
  const working = usePressed(busy)
  const changed = body !== draft.body || segment !== (draft.segment_id ?? '')
  const pending = !!draft.klaviyo_draft_attempt && !draft.klaviyo_campaign_id
  const locked = pending || !!draft.klaviyo_campaign_id
  async function save() {
    setBusy(true)
    setError('')
    try {
      const r = await setupCall<{ draft: SmsDraft }>({
        op: 'saveSms',
        id: draft.id,
        revision: draft.revision,
        body,
        segment: segment.trim() || null
      })
      setDraft(r.draft)
      setBody(r.draft.body)
      setSegment(r.draft.segment_id ?? '')
      setSaved(true)
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'The SMS draft could not be saved.'
      )
    } finally {
      setBusy(false)
    }
  }
  async function exportDraft() {
    setBusy(true)
    setSaved(false)
    setError('')
    try {
      const r = await setupCall<{ draft: SmsDraft }>({
        ...(pending
          ? { op: 'checkSmsExport' }
          : { op: 'exportSms', confirmed: true }),
        id: draft.id,
        revision: draft.revision
      })
      setDraft(r.draft)
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Klaviyo draft status is unavailable.'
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
        {draft.timezone} ·{' '}
        {draft.klaviyo_campaign_id ? 'In Klaviyo' : 'Planned'}
      </p>
      <label>
        SMS copy
        <textarea
          className="campaign-input"
          value={body}
          maxLength={1000}
          readOnly={locked}
          rows={4}
          onChange={(e) => {
            setBody(e.target.value)
            setSaved(false)
          }}
        />
      </label>
      <span>{body.length}/1000 characters</span>
      <div className="campaign-sms-segment">
        <label>
          Klaviyo SMS segment ID
          <input
            className="campaign-input"
            maxLength={64}
            readOnly={locked}
            value={segment}
            onChange={(e) => {
              setSegment(e.target.value)
              setSaved(false)
            }}
          />
        </label>
        {locked ? null : (
          <SegmentMaker
            channel="sms"
            label="Describe a segment"
            onMade={(made) => {
              setSegment(made.id)
              setSaved(false)
            }}
          />
        )}
      </div>
      {error ? <p role="alert">{error}</p> : null}
      {!locked ? (
        <button
          className="campaign-text-button"
          type="button"
          {...working('save')}
          onClick={() => void save()}
          disabled={
            !changed ||
            (!!segment.trim() && !/^[A-Za-z0-9_-]{1,64}$/.test(segment.trim()))
          }
        >
          Save SMS draft
        </button>
      ) : null}
      {saved ? <span role="status">Saved · unscheduled</span> : null}
      {draft.klaviyo_campaign_id ? (
        <>
          <a
            className="campaign-text-button"
            href={`https://www.klaviyo.com/campaign/${encodeURIComponent(draft.klaviyo_campaign_id)}/wizard`}
            target="_blank"
            rel="noreferrer"
          >
            Review in Klaviyo
          </a>
          <p>
            Review the eligible recipients and quiet hours in Klaviyo before
            scheduling.
          </p>
        </>
      ) : pending ? (
        <>
          <p role="status">Waiting for Klaviyo to confirm the draft.</p>
          <button
            className="campaign-text-button"
            type="button"
            {...working('export')}
            onClick={() => void exportDraft()}
          >
            Check Klaviyo draft
          </button>
        </>
      ) : draft.segment_id && draft.body.trim() ? (
        <>
          <p>
            Use a segment of SMS subscribers. This creates a draft for review in
            Klaviyo.
          </p>
          <button
            className="campaign-text-button"
            type="button"
            {...working('export')}
            onClick={() => void exportDraft()}
            disabled={changed}
          >
            Create draft in Klaviyo
          </button>
        </>
      ) : null}
    </fieldset>
  )
}
