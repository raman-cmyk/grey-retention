'use client'
import { useEffect, useId, useRef, useState } from 'react'
import { Maximize2, X } from 'lucide-react'

export function BlockPreview({
  name,
  html,
  example
}: {
  name: string
  html: string
  example?: string | null
}) {
  const titleId = useId()
  const holder = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const [scale, setScale] = useState(0.5)
  const [original, setOriginal] = useState(!!example)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const resize = () => {
      if (holder.current)
        setScale(Math.max(0.1, Math.min(1, holder.current.clientWidth / 700)))
    }
    resize()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(resize)
    if (holder.current) observer.observe(holder.current)
    return () => observer.disconnect()
  }, [])
  const doc = original && example ? example : html
  return (
    <>
      <button
        type="button"
        aria-label={`Preview ${name}`}
        onClick={() => {
          setOpen(true)
          dialog.current?.showModal()
        }}
        className="group relative overflow-hidden rounded-lg bg-white text-left"
      >
        <div
          ref={holder}
          className="pointer-events-none h-64 overflow-hidden"
          aria-hidden="true"
        >
          <iframe
            title={
              example
                ? `${name}, original section`
                : `${name}, drawn in a sample brand`
            }
            tabIndex={-1}
            sandbox=""
            referrerPolicy="no-referrer"
            srcDoc={example ?? html}
            style={{
              width: 700,
              height: 1200,
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
              border: 0
            }}
          />
        </div>
        <span className="absolute right-3 bottom-3 rounded-md bg-white/95 p-2 text-[var(--forest)] shadow-sm">
          <Maximize2 size={15} />
        </span>
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onClose={() => setOpen(false)}
        className="m-auto max-h-[90vh] w-[min(780px,94vw)] overflow-hidden rounded-xl bg-[var(--mist)] p-0 backdrop:bg-black/35"
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close()
        }}
      >
        <div className="flex items-center justify-between gap-4 bg-white px-5 py-4">
          <h2 id={titleId} className="text-base font-medium">
            {name}
          </h2>
          {example ? (
            <div className="flex gap-3 text-sm">
              <button
                type="button"
                aria-pressed={original}
                onClick={() => setOriginal(true)}
                className={original ? 'font-semibold' : ''}
              >
                Original
              </button>
              <button
                type="button"
                aria-pressed={!original}
                onClick={() => setOriginal(false)}
                className={!original ? 'font-semibold' : ''}
              >
                Reusable
              </button>
            </div>
          ) : null}
          <button
            type="button"
            aria-label="Close block preview"
            onClick={() => dialog.current?.close()}
            className="p-1"
          >
            <X size={18} />
          </button>
        </div>
        <div className="h-[72vh] overflow-auto p-5">
          {open ? (
            <iframe
              title={`${name} preview`}
              sandbox=""
              referrerPolicy="no-referrer"
              srcDoc={doc}
              className="mx-auto h-full min-h-96 w-full min-w-[600px] bg-white"
            />
          ) : null}
        </div>
      </dialog>
    </>
  )
}
