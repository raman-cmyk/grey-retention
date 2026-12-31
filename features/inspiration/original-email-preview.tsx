'use client'

import { useEffect, useRef, useState } from 'react'
import { Modal } from '@/components/ui/modal'
import { emailPreview } from '@/lib/email-preview'

/** Direct HTML, as in the original inbox; no screenshot preparation needed. */
export function OriginalEmailPreview({
  html,
  title
}: {
  html: string
  title: string
}) {
  const container = useRef<HTMLButtonElement>(null)
  const [scale, setScale] = useState(0.5)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const el = container.current
    if (!el) return
    const resize = () =>
      setScale(Math.max(0.1, Math.min(1, el.clientWidth / emailPreview.width)))
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return (
    <>
      <button
        ref={container}
        type="button"
        aria-label={`View full email: ${title}`}
        onClick={() => setOpen(true)}
        className="relative block aspect-[1/3] w-full cursor-pointer overflow-hidden rounded-[var(--radius-md)] bg-[var(--white)] text-left focus-visible:outline-2 focus-visible:outline-offset-4"
      >
        <iframe
          title={`Preview: ${title}`}
          sandbox=""
          referrerPolicy="no-referrer"
          srcDoc={html}
          loading="lazy"
          tabIndex={-1}
          aria-hidden
          width={emailPreview.width}
          height={emailPreview.height}
          style={{ transform: `scale(${scale})`, transformOrigin: 'top left' }}
          className="pointer-events-none absolute top-0 left-0 border-0 bg-white"
        />
      </button>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="type-caption w-fit cursor-pointer text-[var(--forest)] underline underline-offset-4"
      >
        View full email
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={title}
        cancelLabel="Close"
      >
        {open ? (
          <iframe
            title={`Full email: ${title}`}
            sandbox=""
            referrerPolicy="no-referrer"
            srcDoc={html}
            className="mx-auto block h-[65dvh] w-full max-w-[600px] border-0 bg-white"
          />
        ) : null}
      </Modal>
    </>
  )
}
