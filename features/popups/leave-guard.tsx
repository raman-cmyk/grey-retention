'use client'

import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/gros/button'
import styles from './editor.module.css'

/**
 * Same-tab links inside the app with unsaved popup edits ask first.
 * Returns the destination the owner tried to open, or null.
 */
export function useLeaveGuard(dirty: boolean) {
  const [target, setTarget] = useState<string | null>(null)
  const dirtyNow = useRef(dirty)
  useEffect(() => {
    dirtyNow.current = dirty
  }, [dirty])
  useEffect(() => {
    const click = (event: MouseEvent) => {
      if (
        !dirtyNow.current ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return
      const anchor =
        event.target instanceof Element
          ? event.target.closest<HTMLAnchorElement>('a[href]')
          : null
      if (
        !anchor ||
        (anchor.target && anchor.target !== '_self') ||
        anchor.hasAttribute('download')
      )
        return
      const url = new URL(anchor.href, window.location.href)
      // Other websites unload this page, so the browser's own prompt covers them.
      if (url.origin !== window.location.origin) return
      if (
        url.pathname === window.location.pathname &&
        url.search === window.location.search
      )
        return
      // Next's Link skips navigation when the click is already prevented.
      event.preventDefault()
      setTarget(`${url.pathname}${url.search}${url.hash}`)
    }
    document.addEventListener('click', click, true)
    return () => document.removeEventListener('click', click, true)
  }, [])
  return { target, clear: () => setTarget(null) }
}

export function LeaveDialog({
  pending,
  onSave,
  onDiscard,
  onStay
}: {
  pending: boolean
  onSave: () => void
  onDiscard: () => void
  onStay: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return (
    <dialog
      ref={dialog}
      className={styles.review}
      aria-labelledby="popup-leave-title"
      onCancel={(e) => {
        e.preventDefault()
        if (!pending) onStay()
      }}
    >
      <h2 id="popup-leave-title">Save your changes?</h2>
      <p>This popup has changes that are not saved yet.</p>
      <div className={styles.actions}>
        <Button
          size="row"
          label="Save"
          aria-busy={pending}
          disabled={pending}
          onClick={onSave}
        />
        <Button
          kind="outline"
          size="row"
          label="Discard"
          disabled={pending}
          onClick={onDiscard}
        />
        <Button
          kind="quiet"
          size="row"
          label="Keep editing"
          disabled={pending}
          onClick={onStay}
        />
      </div>
    </dialog>
  )
}
