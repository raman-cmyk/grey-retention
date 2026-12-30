'use client'

import { useEffect, useRef } from 'react'
import { Button } from '@/components/gros/button'
import type { Blocker } from './build'
import styles from './editor.module.css'

export function PublishReview({
  blockers,
  warnings,
  emailCode = null,
  connected,
  pending,
  onClose,
  onPublish,
  onFix
}: {
  blockers: Blocker[]
  warnings: string[]
  /** The code visitors get by email: a Klaviyo welcome email must send it. */
  emailCode?: string | null
  connected: boolean
  pending: boolean
  onClose: () => void
  onPublish: () => void
  onFix?: (field: Blocker['field']) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return (
    <dialog
      ref={dialog}
      className={styles.review}
      aria-labelledby="popup-publish-title"
      onCancel={(e) => {
        e.preventDefault()
        if (!pending) onClose()
      }}
    >
      <h2 id="popup-publish-title">Publish to Klaviyo</h2>
      <p>
        Your uploaded design is converted into Klaviyo form blocks. Review any
        differences before putting it on your website.
      </p>
      {!connected ? (
        <p className={styles.notice}>
          <a href="/settings?section=connections">Connect Klaviyo</a> and load a
          real sign-up list first. Sample lists cannot be published.
        </p>
      ) : null}
      {emailCode ? (
        <p className={styles.notice} role="note">
          Visitors get their code by email. Make sure a Klaviyo welcome email
          sends {emailCode} to new sign-ups from this list. GROS cannot check
          this for you.
        </p>
      ) : null}
      {blockers.length ? (
        <div>
          <h3>Finish setup</h3>
          <ul>
            {blockers.map((b) => (
              <li key={b.field}>
                {b.message}
                {onFix ? (
                  <Button
                    kind="quiet"
                    size="row"
                    label="Fix"
                    aria-label={`Fix: ${b.message}`}
                    disabled={pending}
                    onClick={() => onFix(b.field)}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {warnings.length ? (
        <div>
          <h3>Design differences</h3>
          <ul>
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <p>
        Klaviyo needs Forms read/write access and its onsite script on your
        store. After publishing, check the form on your website in desktop and
        mobile views.
      </p>
      <p>
        For a custom interaction to look and behave exactly as the preview, it
        needs the GROS storefront embed. A native Klaviyo form is a separate
        rendering and needs its own visual check.
      </p>
      <div className={styles.actions}>
        <Button
          kind="outline"
          size="row"
          label="Back to editing"
          disabled={pending}
          onClick={onClose}
        />
        <Button
          size="row"
          label="Publish now"
          aria-busy={pending}
          disabled={pending || blockers.length > 0 || !connected}
          onClick={onPublish}
        />
      </div>
    </dialog>
  )
}
