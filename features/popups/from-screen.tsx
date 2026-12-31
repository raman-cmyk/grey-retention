'use client'

import type { Route } from 'next'
import { useEffect, useRef, useState, useTransition } from 'react'
import { ImagePlus } from 'lucide-react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { Answer } from './controls'
import { popupFrom } from './from-action'
import from from './from.module.css'
import { shrinkPicture } from './shrink-picture'
import { StudioDialog } from './studio-dialog'
import styles from './studio.module.css'

const types = 'image/png,image/jpeg,image/webp,image/gif'

/** POP-FROM-001: a link or a picture of a popup becomes the brand's own. */
export function FromScreen({ canEdit }: { canEdit: boolean }) {
  const [link, setLink] = useState('')
  const [picture, setPicture] = useState<{ file: File; url: string } | null>(
    null
  )
  const [over, setOver] = useState(false)
  const [error, setError] = useState<string>()
  const [pending, start] = useTransition()
  const input = useRef<HTMLInputElement>(null)
  const locked = !canEdit || pending

  useEffect(
    () => () => {
      if (picture) URL.revokeObjectURL(picture.url)
    },
    [picture]
  )
  const take = (file: File | null | undefined) => {
    if (!file || locked) return
    if (!types.split(',').includes(file.type)) {
      setError('Use a PNG or JPG picture.')
      return
    }
    setError(undefined)
    setLink('')
    setPicture({ file, url: URL.createObjectURL(file) })
  }
  // A copied screenshot can be pasted anywhere in the window.
  const paste = useRef(take)
  useEffect(() => {
    paste.current = take
  })
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) =>
        f.type.startsWith('image/')
      )
      if (!file) return
      e.preventDefault()
      paste.current(file)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [])

  const ready = !!picture || !!link.trim()
  const make = () => {
    if (locked || !ready) return
    start(async () => {
      setError(undefined)
      try {
        const form = new FormData()
        if (picture) form.set('picture', await shrinkPicture(picture.file))
        else form.set('link', link.trim())
        const result = await popupFrom(form)
        if (result?.error) setError(result.error)
      } catch (e) {
        // The redirect to the new popup also lands here: Next handles it.
        const digest = (e as { digest?: unknown })?.digest
        if (typeof digest === 'string' && digest.startsWith('NEXT_REDIRECT'))
          throw e
        setError('GROS could not make this popup. Try again.')
      }
    })
  }

  return (
    <StudioDialog
      title="Seen one you like?"
      step={1}
      foot={
        <>
          <strong>GROS uses your logo, colors, photos and offer.</strong>
          <div className={styles.footActions}>
            <Link
              href={'/popups/new' as Route}
              scroll={false}
              className={styles.grey}
            >
              Back
            </Link>
            <button
              type="submit"
              form="popup-from"
              className={styles.dark}
              disabled={locked || !ready}
              aria-busy={pending}
            >
              Make it mine
            </button>
          </div>
        </>
      }
    >
      <form
        id="popup-from"
        className={from.form}
        onSubmit={(e) => {
          e.preventDefault()
          make()
        }}
      >
        <Answer error={error} />
        <input
          ref={input}
          type="file"
          accept={types}
          className="sr-only"
          tabIndex={-1}
          aria-label="Picture of the popup"
          disabled={locked}
          onChange={(e) => {
            take(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        <button
          type="button"
          className={from.drop}
          data-over={over}
          data-full={!!picture}
          disabled={locked}
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setOver(false)
            take(e.dataTransfer.files[0])
          }}
        >
          {picture ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- a local file, never sent through the image service */}
              <img src={picture.url} alt="The popup you like" />
              <span className={from.change}>Change picture</span>
            </>
          ) : (
            <>
              <span className={from.icon} aria-hidden="true">
                <ImagePlus size={22} />
              </span>
              <strong>Add a picture</strong>
              <span>Drop it, paste it or click to choose</span>
            </>
          )}
        </button>
        <label className={from.link}>
          <span>Or paste a link</span>
          <input
            type="text"
            inputMode="url"
            autoComplete="off"
            maxLength={2000}
            placeholder="https://"
            value={link}
            disabled={locked}
            onChange={(e) => {
              setLink(e.target.value)
              setError(undefined)
              if (e.target.value.trim()) setPicture(null)
            }}
          />
          <small>
            Best for pictures and design sites. For a popup on a store, add a
            screenshot.
          </small>
        </label>
      </form>
    </StudioDialog>
  )
}
