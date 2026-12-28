'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { Check, ImagePlus, X } from 'lucide-react'
import type { PopupContent } from './content'
import type { PopupEditorView } from './page-model'
import { safeImageUrl } from './slots'
import styles from './editor.module.css'

export function ChatPhotoPicker({
  content,
  view,
  disabled,
  onChange
}: {
  content: PopupContent
  view: PopupEditorView
  disabled: boolean
  onChange: (content: PopupContent) => void
}) {
  const [open, setOpen] = useState(true)
  const [slot, setSlot] = useState<'image' | 'logo'>('image')
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (open) dialog.current?.showModal()
  }, [open])
  const close = () => {
    setOpen(false)
    trigger.current?.focus()
  }
  const select = (value: string) => {
    if (disabled) return
    if (value && !safeImageUrl(value)) {
      setError('Use a public https image link.')
      return
    }
    const next: PopupContent = {
      ...content,
      values: { ...content.values, [slot]: value },
      sources: { ...content.sources, [slot]: 'owner' }
    }
    if (slot === 'image') {
      // Crop around the subject the photo check found; none for a pasted link.
      const focus = view.photos.find((p) => p.url === value)?.focus
      delete next.imageFocus
      if (value && focus) next.imageFocus = { url: value, ...focus }
    }
    onChange(next)
    close()
  }
  const photos = [
    ...new Map(
      [
        ...(slot === 'logo' && view.brandLogo
          ? [{ url: view.brandLogo, alt: 'Brand logo' }]
          : []),
        ...(content.values[slot]
          ? [{ url: content.values[slot], alt: 'Current image' }]
          : []),
        ...view.photos
      ].map((photo) => [photo.url, photo])
    ).values()
  ]
  return (
    <div className={styles.photoTool}>
      <button
        ref={trigger}
        type="button"
        className={styles.photoTrigger}
        onClick={() => {
          setOpen(true)
          setUrl('')
          setError('')
        }}
      >
        {content.values.image ? (
          // eslint-disable-next-line @next/next/no-img-element -- real brand photo
          <img src={content.values.image} alt="Current popup picture" />
        ) : (
          <ImagePlus size={24} />
        )}
        <span>Choose a picture or logo</span>
      </button>
      {open ? (
        <dialog
          ref={dialog}
          className={styles.photoDialog}
          aria-labelledby="popup-photo-title"
          onCancel={(e) => {
            e.preventDefault()
            close()
          }}
        >
          <div className={styles.dialogHeader}>
            <h2 id="popup-photo-title">Choose an image</h2>
            <button
              type="button"
              aria-label="Close image picker"
              onClick={close}
            >
              <X size={20} />
            </button>
          </div>
          <div
            className={styles.imageTabs}
            role="group"
            aria-label="Image placement"
          >
            {(['image', 'logo'] as const).map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={slot === key}
                onClick={() => {
                  setSlot(key)
                  setError('')
                }}
              >
                {key === 'image' ? 'Picture' : 'Logo'}
              </button>
            ))}
          </div>
          <ul className={styles.photoGrid} aria-label="Brand images">
            {photos.map((photo, index) => (
              <li key={photo.url}>
                <button
                  type="button"
                  aria-label={`Use image ${index + 1}${photo.alt ? `: ${photo.alt}` : ''}`}
                  aria-pressed={content.values[slot] === photo.url}
                  disabled={disabled}
                  onClick={() => select(photo.url)}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- real brand photo */}
                  <img src={photo.url} alt={photo.alt} loading="lazy" />
                  {content.values[slot] === photo.url ? (
                    <span>
                      <Check size={16} />
                    </span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
          {view.photosChecking ? (
            <p className={styles.hint}>
              {view.photos.length ? 'More of your photos' : 'Your photos'} are
              still being checked for words, badges and watermarks. Clean ones
              appear here when their check is done.
            </p>
          ) : !view.photos.length ? (
            <p className={styles.hint}>
              No brand photos without words on them yet. Photos with text,
              badges or watermarks are left out.{' '}
              <Link href="/brand/photos">Add a photo</Link>
            </p>
          ) : null}
          <form
            className={styles.imageUrl}
            onSubmit={(e) => {
              e.preventDefault()
              select(url.trim())
            }}
          >
            <label htmlFor="popup-image-url">Image link</label>
            <div>
              <input
                id="popup-image-url"
                type="url"
                placeholder="https://…"
                value={url}
                maxLength={600}
                disabled={disabled}
                onChange={(e) => setUrl(e.target.value)}
              />
              <button type="submit" disabled={disabled || !url.trim()}>
                Use image
              </button>
            </div>
            {error ? (
              <p className={styles.error} role="alert">
                {error}
              </p>
            ) : null}
          </form>
          {content.values[slot] ? (
            <button
              className={styles.textButton}
              type="button"
              disabled={disabled}
              onClick={() => select('')}
            >
              Remove {slot === 'image' ? 'picture' : 'logo'}
            </button>
          ) : null}
        </dialog>
      ) : null}
    </div>
  )
}
