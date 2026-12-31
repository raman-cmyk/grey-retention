'use client'

import Link from 'next/link'
import { useId, useState } from 'react'
import { Check } from 'lucide-react'
import type { PopupContent } from './content'
import { choosePicture, type PicturePlace } from './look-checks'
import type { PopupEditorView } from './page-model'
import { uncheckedImage } from './photo-pick'
import { safeImageUrl } from './slots'
import styles from './panel-look.module.css'

/** Two rows; the rest is one click away. */
const firstPhotos = 8

/** POP-EDIT-001: the popup's picture, chosen from the brand's own photos. */
export function PicturePicker({
  content,
  view,
  disabled,
  onChange,
  place = 'image'
}: {
  content: PopupContent
  view: Pick<PopupEditorView, 'photos' | 'photosChecking'>
  disabled: boolean
  onChange: (content: PopupContent) => void
  /** The phone number's page can show another picture. */
  place?: PicturePlace
}) {
  const [all, setAll] = useState(false)
  const [broken, setBroken] = useState<string | null>(null)
  const main = content.values.image
  const other = place === 'phoneImage' ? (content.phoneImage?.url ?? '') : ''
  const current = other || main
  const listed = view.photos.some((p) => p.url === current)
  const photos = [
    ...(current && !listed ? [{ url: current, alt: 'Current picture' }] : []),
    ...view.photos
  ]
  // The chosen one is never hidden behind "Show all".
  const at = photos.findIndex((p) => p.url === current)
  const shown = all || at >= firstPhotos ? photos : photos.slice(0, firstPhotos)
  const pick = (url: string) => {
    setBroken(null)
    onChange(choosePicture(content, view.photos, place, url))
  }
  const removable = place === 'phoneImage' ? !!other : !!main
  return (
    <section className={styles.part} data-popup-field={place}>
      <div className={styles.top}>
        <h3>{place === 'phoneImage' ? 'Picture on this page' : 'Picture'}</h3>
        {photos.length ? <Link href="/brand/photos">Your photos</Link> : null}
      </div>
      {photos.length ? (
        <ul className={styles.photos} aria-label="Brand images">
          {shown.map((photo, i) => (
            <li key={photo.url}>
              <button
                type="button"
                aria-label={`Use image ${i + 1}${photo.alt ? `: ${photo.alt}` : ''}`}
                aria-pressed={photo.url === current}
                disabled={disabled}
                onClick={() => pick(photo.url)}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- the brand's own public photo */}
                <img
                  src={photo.url}
                  alt=""
                  loading="lazy"
                  onError={() => {
                    if (photo.url === current) setBroken(photo.url)
                  }}
                />
                {photo.url === current ? (
                  <span>
                    <Check size={14} aria-hidden="true" />
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {broken && broken === current ? (
        <p role="alert" className={styles.need}>
          This picture does not open. Choose another one.
        </p>
      ) : place === 'image' && uncheckedImage(content) ? (
        <p className={styles.quiet}>
          This photo is still being checked. It shows whole until then.
        </p>
      ) : null}
      {view.photosChecking ? (
        <p className={styles.quiet}>
          {view.photosChecking} {view.photos.length ? 'more ' : ''}
          {view.photosChecking === 1 ? 'photo is' : 'photos are'} still being
          checked.
        </p>
      ) : !view.photos.length ? (
        <p className={styles.quiet}>
          No photos without words on them yet.{' '}
          <Link href="/brand/photos">Add a photo</Link>
        </p>
      ) : null}
      <ImageLink
        what="picture"
        disabled={disabled}
        onUse={pick}
        onRemove={removable ? () => pick('') : undefined}
        removeWords={
          place === 'phoneImage' ? 'Same as other pages' : 'Remove picture'
        }
      >
        {!all && shown.length < photos.length ? (
          <button type="button" onClick={() => setAll(true)}>
            Show all {photos.length}
          </button>
        ) : null}
      </ImageLink>
    </section>
  )
}

/** "Paste a link" opens one field; "Remove" sits beside it. */
export function ImageLink({
  what,
  disabled,
  onUse,
  onRemove,
  removeWords,
  children
}: {
  what: string
  disabled: boolean
  onUse: (url: string) => void
  onRemove?: () => void
  removeWords: string
  children?: React.ReactNode
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  return (
    <>
      {disabled ? null : (
        <div className={styles.links}>
          {children}
          <button
            type="button"
            aria-expanded={open}
            aria-label={`Paste a ${what} link`}
            onClick={() => {
              setOpen(!open)
              setError('')
            }}
          >
            Paste a link
          </button>
          {onRemove ? (
            <button type="button" onClick={onRemove}>
              {removeWords}
            </button>
          ) : null}
        </div>
      )}
      {open && !disabled ? (
        <form
          className={styles.link}
          onSubmit={(e) => {
            e.preventDefault()
            const safe = safeImageUrl(url)
            if (!safe)
              return setError('Use a picture link that starts with https://')
            onUse(safe)
            setUrl('')
            setOpen(false)
          }}
        >
          <input
            aria-label="Image link"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            autoFocus
            inputMode="url"
            placeholder="https://…"
            maxLength={600}
            value={url}
            onChange={(e) => {
              setUrl(e.target.value)
              setError('')
            }}
          />
          <button type="submit" disabled={!url.trim()}>
            Use
          </button>
          {error ? (
            <p id={`${id}-error`} role="alert" className={styles.need}>
              {error}
            </p>
          ) : null}
        </form>
      ) : null}
    </>
  )
}
