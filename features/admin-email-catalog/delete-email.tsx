'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertDialog } from '@/components/ui/alert-dialog'
import { catalogAdminEndpoint } from './contracts'
import type { LibraryCard } from './library-grid'

async function change(body: object) {
  const response = await fetch(catalogAdminEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  const result = (await response.json().catch(() => null)) as {
    error?: string
    deletedAt?: string | null
  } | null
  if (!response.ok)
    throw new Error(
      result?.error || 'The email could not be changed. Try again.'
    )
  return result
}

export function useCatalogDeletion(onDeleted: () => void) {
  const router = useRouter()
  const [target, setTarget] = useState<LibraryCard | null>(null)
  const [hidden, setHidden] = useState<Set<string>>(() => new Set())
  const [receipt, setReceipt] = useState<{
    card: LibraryCard
    deletedAt: string
  } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function remove() {
    if (!target || busy) return
    setBusy(true)
    setError('')
    try {
      const result = await change({ action: 'delete', id: target.id })
      if (!result?.deletedAt)
        throw new Error(
          'Deletion could not be confirmed. Reload and try again.'
        )
      setHidden((current) => new Set(current).add(target.id))
      setReceipt({ card: target, deletedAt: result.deletedAt })
      setTarget(null)
      onDeleted()
      router.refresh()
    } catch (error) {
      setError((error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function undo() {
    if (!receipt || busy) return
    setBusy(true)
    setError('')
    try {
      const result = await change({
        action: 'restore',
        id: receipt.card.id,
        deletedAt: receipt.deletedAt
      })
      if (result?.deletedAt !== null)
        throw new Error('Restore could not be confirmed. Reload and try again.')
      setHidden((current) => {
        const next = new Set(current)
        next.delete(receipt.card.id)
        return next
      })
      setReceipt(null)
      router.refresh()
    } catch (error) {
      setError((error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return {
    hidden,
    busy,
    request(card: LibraryCard) {
      if (!busy) {
        setError('')
        setTarget(card)
      }
    },
    notice: receipt ? (
      <div
        role="status"
        className="type-caption flex flex-wrap items-center gap-3"
      >
        <span>Deleted “{receipt.card.title}”</span>
        <button
          type="button"
          disabled={busy}
          aria-busy={busy}
          onClick={() => void undo()}
          className="underline disabled:opacity-40"
        >
          Undo
        </button>
        {error && !target ? <span role="alert">{error}</span> : null}
      </div>
    ) : null,
    confirmation: (
      <AlertDialog
        open={!!target}
        title="Delete email?"
        confirmLabel="Delete email"
        pending={busy}
        onConfirm={() => void remove()}
        onCancel={() => setTarget(null)}
      >
        <p className="break-words">{target?.title}</p>
        <p className="mt-2">
          Remove it from the library and recommendations. You can undo this
          afterward.
        </p>
        {error ? (
          <p role="alert" className="mt-2">
            {error}
          </p>
        ) : null}
      </AlertDialog>
    )
  }
}
