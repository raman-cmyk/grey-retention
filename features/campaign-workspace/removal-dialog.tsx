'use client'

import { useEffect, useRef, useState } from 'react'
import { campaignRemovalAction } from './removal-actions'
import type { CampaignCard } from './contracts'

export function CampaignRemovalDialog({
  card,
  month,
  close,
  removed,
  refresh
}: {
  card: CampaignCard
  month: string
  close: () => void
  removed: (id: string) => void
  refresh: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const submitting = useRef(false)
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState(!!card.removalPending)
  const [error, setError] = useState('')
  const [gone, setGone] = useState(false)
  useEffect(() => {
    const el = dialog.current
    el?.showModal()
    return () => el?.close()
  }, [])
  useEffect(() => {
    if (!pending) return
    let live = true
    let timer: ReturnType<typeof setTimeout>
    async function check() {
      try {
        const result = await campaignRemovalAction({ op: 'read', id: card.id })
        if (!live) return
        if ('state' in result && result.state === 'removed') {
          if (result.gone) setGone(true)
          else removed(card.id)
        } else if (result.error) {
          setError(result.error)
          setPending(false)
          refresh()
        } else timer = setTimeout(check, 3500)
      } catch {
        if (live) {
          setError(
            'The deletion status could not be checked. Close and reopen the campaign to try again.'
          )
          setPending(false)
        }
      }
    }
    timer = setTimeout(check, 3500)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [card.id, pending, refresh, removed])
  async function confirm() {
    if (submitting.current) return
    submitting.current = true
    setBusy(true)
    setError('')
    try {
      const result = await campaignRemovalAction({
        op: 'delete',
        id: card.id,
        month,
        confirmed: true
      })
      if ('state' in result && result.state === 'removed') {
        if (result.gone) setGone(true)
        else removed(card.id)
      } else if ('state' in result && result.state === 'pending') {
        setPending(true)
        refresh()
      } else {
        setError(result.error ?? 'Check delivery status before deleting.')
      }
    } catch {
      setError('The campaign could not be deleted. Try again.')
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }
  async function done() {
    if (submitting.current) return
    submitting.current = true
    setBusy(true)
    // Read here, so the page does not say it again. If this fails, it does.
    await campaignRemovalAction({ op: 'seen', id: card.id }).catch(() => null)
    removed(card.id)
  }
  if (gone)
    return (
      <dialog
        ref={dialog}
        className="campaign-delete-dialog"
        aria-labelledby="campaign-deletion-title"
        onCancel={(event) => {
          event.preventDefault()
          void done()
        }}
      >
        <h2 id="campaign-deletion-title">Campaign deleted</h2>
        <p role="status">
          <strong>{card.title}</strong> was already deleted in Klaviyo, so it is
          deleted here too.
        </p>
        <div className="campaign-view-actions">
          <button
            type="button"
            className="campaign-button"
            disabled={busy}
            aria-busy={busy}
            onClick={() => void done()}
          >
            Done
          </button>
        </div>
      </dialog>
    )
  return (
    <dialog
      ref={dialog}
      className="campaign-delete-dialog"
      aria-labelledby="campaign-deletion-title"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) close()
      }}
    >
      <h2 id="campaign-deletion-title">
        {pending ? 'Deleting campaign' : 'Delete campaign?'}
      </h2>
      <p>
        <strong>{card.title}</strong>
      </p>
      <p>
        {pending
          ? 'Waiting for Klaviyo to confirm the campaign is back in draft.'
          : card.state === 'scheduled'
            ? 'GROS will pull this campaign back in Klaviyo before removing it from Campaigns.'
            : 'This removes the campaign from the calendar and list.'}
      </p>
      {error ? <p role="alert">{error}</p> : null}
      <div className="campaign-view-actions">
        <button
          type="button"
          className="campaign-button secondary"
          disabled={busy}
          onClick={close}
        >
          {pending ? 'Close' : 'Cancel'}
        </button>
        {!pending ? (
          <button
            type="button"
            className="campaign-button campaign-delete-confirm"
            disabled={busy}
            aria-busy={busy}
            onClick={() => void confirm()}
          >
            Delete campaign
          </button>
        ) : null}
      </div>
    </dialog>
  )
}
