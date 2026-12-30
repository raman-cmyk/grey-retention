'use client'

import { usePressed } from '@/components/ui/use-pressed'
import Image from 'next/image'
import { useState, useTransition } from 'react'
import { Plus, FolderInput, Upload } from 'lucide-react'
import { Modal } from '@/components/ui/modal'
import { Button, buttonClasses } from '@/components/gros/button'
import { ActionButton } from '@/components/gros/action'
import { importAssets } from './actions'
import { previewDriveImages, importDriveImages } from './drive-actions'
import {
  driveBatchSize,
  type DriveListing,
  type DriveOutcome
} from './drive-types'

export function AddImages() {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'drive' | 'upload'>('drive')
  const [link, setLink] = useState('')
  const [listing, setListing] = useState<DriveListing | null>(null)
  const [selected, setSelected] = useState(new Set<string>())
  const [outcomes, setOutcomes] = useState<DriveOutcome[]>([])
  const [error, setError] = useState('')
  const [progress, setProgress] = useState('')
  const [pending, startTransition] = useTransition()
  const working = usePressed(pending)
  const saved = new Set(
    outcomes.filter((o) => o.status !== 'failed').map((o) => o.id)
  )
  const changeLink = (value: string) => {
    setLink(value)
    setListing(null)
    setSelected(new Set())
    setOutcomes([])
    setError('')
  }
  const preview = () =>
    startTransition(async () => {
      setError('')
      try {
        const result = await previewDriveImages(link)
        if ('error' in result) setError(result.error)
        else {
          setListing(result)
          setSelected(new Set(result.files.map((f) => f.id)))
          setOutcomes([])
        }
      } catch {
        setError('Could not open the folder. Try again.')
      } finally {
        setProgress('')
      }
    })
  const add = () =>
    startTransition(async () => {
      const ids = [...selected]
      setError('')
      try {
        for (let index = 0; index < ids.length; index += driveBatchSize) {
          setProgress(
            `Importing ${index + 1}–${Math.min(index + driveBatchSize, ids.length)} of ${ids.length}…`
          )
          const result = await importDriveImages({
            link,
            ids: ids.slice(index, index + driveBatchSize)
          })
          if ('error' in result) {
            setError(result.error)
            break
          }
          setOutcomes((previous) => [
            ...previous.filter(
              (o) => !result.outcomes.some((n) => n.id === o.id)
            ),
            ...result.outcomes
          ])
          setSelected(
            (previous) =>
              new Set(
                [...previous].filter(
                  (id) =>
                    !result.outcomes.some(
                      (o) => o.id === id && o.status !== 'failed'
                    )
                )
              )
          )
        }
      } catch {
        setError(
          'Import interrupted. Saved images are kept; retry the remaining images.'
        )
      } finally {
        setProgress('')
      }
    })
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={buttonClasses('main', 'row')}
      >
        <Plus size={18} aria-hidden /> Add images
      </button>
      <Modal
        open={open}
        title="Add images"
        onClose={() => {
          if (!pending) setOpen(false)
        }}
        cancelLabel="Done"
        footer={
          mode === 'drive' && listing ? (
            <Button
              label={`Import ${selected.size} ${selected.size === 1 ? 'image' : 'images'}`}
              disabled={pending || !selected.size}
              {...working('import')}
              onClick={add}
            />
          ) : undefined
        }
      >
        <div className="flex flex-col gap-5" aria-busy={pending}>
          <div className="flex gap-2" aria-label="Image source">
            <button
              type="button"
              className={buttonClasses(
                mode === 'drive' ? 'main' : 'outline',
                'row'
              )}
              aria-pressed={mode === 'drive'}
              disabled={pending}
              onClick={() => setMode('drive')}
            >
              <FolderInput size={18} aria-hidden />
              Google Drive
            </button>
            <button
              type="button"
              className={buttonClasses(
                mode === 'upload' ? 'main' : 'outline',
                'row'
              )}
              aria-pressed={mode === 'upload'}
              disabled={pending}
              onClick={() => setMode('upload')}
            >
              <Upload size={18} aria-hidden />
              Upload files
            </button>
          </div>
          {mode === 'drive' ? (
            <>
              <form
                onSubmit={(event) => {
                  event.preventDefault()
                  preview()
                }}
                className="flex flex-col gap-2"
              >
                <label htmlFor="drive-image-folder" className="type-label">
                  Google Drive folder link
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    id="drive-image-folder"
                    type="url"
                    required
                    value={link}
                    maxLength={1000}
                    disabled={pending}
                    onChange={(event) => changeLink(event.target.value)}
                    placeholder="https://drive.google.com/drive/folders/…"
                    className="type-body min-w-0 flex-1 rounded-lg border border-[var(--line)] px-3 py-2"
                    aria-describedby="drive-image-help"
                  />
                  <Button
                    label="Preview images"
                    type="submit"
                    kind="outline"
                    size="row"
                    disabled={pending || !link.trim()}
                    {...working('preview')}
                  />
                </div>
                <p
                  id="drive-image-help"
                  className="type-caption text-[var(--stone)]"
                >
                  Use a folder with link access. PNG, JPG and WebP, up to 10 MB
                  each. Includes subfolders.
                </p>
              </form>
              {listing?.warnings?.map((warning) => (
                <p role="status" key={warning} className="type-caption">
                  {warning}
                </p>
              ))}
              {listing ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <p className="type-body">{selected.size} selected</p>
                    <Button
                      label={selected.size ? 'Deselect all' : 'Select all'}
                      kind="quiet"
                      size="row"
                      disabled={pending}
                      onClick={() =>
                        setSelected(
                          selected.size
                            ? new Set()
                            : new Set(
                                listing.files
                                  .filter((f) => !saved.has(f.id))
                                  .map((f) => f.id)
                              )
                        )
                      }
                    />
                  </div>
                  {listing.limited ? (
                    <p className="type-caption">
                      Preview limit reached. Open a smaller subfolder to import
                      the remaining images.
                    </p>
                  ) : null}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {listing.files.map((file) => {
                      const outcome = outcomes.find((o) => o.id === file.id)
                      const thumbnail = new URL(
                        'https://drive.google.com/thumbnail'
                      )
                      thumbnail.searchParams.set('id', file.id)
                      thumbnail.searchParams.set('sz', 'w240')
                      if (file.resourceKey)
                        thumbnail.searchParams.set(
                          'resourcekey',
                          file.resourceKey
                        )
                      return (
                        <label
                          key={file.id}
                          className="flex min-w-0 cursor-pointer flex-col gap-2"
                        >
                          <span className="relative flex aspect-square items-center justify-center overflow-hidden rounded-lg bg-[var(--mist)]">
                            <Image
                              src={thumbnail.toString()}
                              alt=""
                              width={160}
                              height={160}
                              unoptimized
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-contain"
                            />
                            <input
                              type="checkbox"
                              aria-label={file.name}
                              checked={selected.has(file.id)}
                              disabled={pending || saved.has(file.id)}
                              onChange={(event) =>
                                setSelected((previous) => {
                                  const next = new Set(previous)
                                  if (event.target.checked) next.add(file.id)
                                  else next.delete(file.id)
                                  return next
                                })
                              }
                              className="absolute top-2 left-2 size-4 accent-[var(--forest)]"
                            />
                          </span>
                          <span
                            className="type-caption truncate"
                            title={file.name}
                          >
                            {file.name}
                          </span>
                          {outcome ? (
                            <span
                              className="type-caption"
                              title={outcome.error}
                            >
                              {outcome.status === 'stored'
                                ? 'Added'
                                : outcome.status === 'duplicate'
                                  ? 'Already saved'
                                  : 'Failed — select to retry'}
                            </span>
                          ) : null}
                        </label>
                      )
                    })}
                  </div>
                </>
              ) : null}
              <p role="status" className="type-caption empty:hidden">
                {progress ||
                  (outcomes.length
                    ? `${outcomes.filter((o) => o.status === 'stored').length} added · ${outcomes.filter((o) => o.status === 'duplicate').length} already saved · ${outcomes.filter((o) => o.status === 'failed').length} failed`
                    : '')}
              </p>
              {error ? (
                <p
                  role="alert"
                  className="type-caption text-[var(--signal-ink)]"
                >
                  {error}
                </p>
              ) : null}
            </>
          ) : (
            <ActionButton action={importAssets} label="Upload images">
              <label htmlFor="brand-image-uploads" className="type-label">
                Choose images or a ZIP
              </label>
              <input
                id="brand-image-uploads"
                name="files"
                type="file"
                multiple
                required
                accept="image/png,image/jpeg,image/webp,.zip"
                className="type-body w-full"
              />
              <p className="type-caption text-[var(--stone)]">
                Up to 100 images, 10 MB per upload.
              </p>
            </ActionButton>
          )}
        </div>
      </Modal>
    </>
  )
}
