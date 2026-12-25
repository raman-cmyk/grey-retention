'use client'

import { ChevronLeft, ChevronRight, Mail, Trash2, X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { buttonClasses } from '@/components/gros/button'
import { CatalogRetry } from './intake-form'
import { useCatalogDeletion } from './delete-email'

/** One email in the admin library, ready to draw (built on the server). */
export type LibraryCard = {
  id: string
  /** The email's own headline, or the file name before it is labelled. */
  title: string
  file: string
  meta: string
  thumb: string | null
  htmlPreview: string | null
  download: string | null
  figma: string | null
  /** Queued, processing or a problem: shown instead of the labels. */
  status: string | null
  canRetry: boolean
  summary: string | null
  useWhen: string[]
  keywords: string[]
  matches: string[]
  facts: { label: string; value: string }[]
}

const iconButton =
  'inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-[var(--mist)] disabled:cursor-not-allowed disabled:opacity-30'

function Thumb({ card, eager }: { card: LibraryCard; eager: boolean }) {
  return (
    <span className="relative block aspect-[3/4] overflow-hidden rounded-[var(--radius-md)] bg-[var(--white)]">
      {card.thumb ? (
        // eslint-disable-next-line @next/next/no-img-element -- private stored preview, no image optimization required
        <img
          src={card.thumb}
          alt=""
          loading={eager ? 'eager' : 'lazy'}
          className="block size-full object-cover object-top"
        />
      ) : (
        <span className="flex size-full items-center justify-center text-[var(--stone)]">
          <Mail size={28} strokeWidth={1.5} aria-hidden />
        </span>
      )}
      {card.htmlPreview ? (
        <HtmlThumbnail url={card.htmlPreview} title={card.title} />
      ) : null}
    </span>
  )
}

function usePreviewSource(url: string, enabled = true) {
  const [html, setHtml] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    void fetch(url, { signal: controller.signal, cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('preview_unavailable')
        const body: unknown = await response.json()
        if (
          !body ||
          typeof body !== 'object' ||
          !('html' in body) ||
          typeof body.html !== 'string'
        )
          throw new Error('preview_unavailable')
        if (!controller.signal.aborted) setHtml(body.html)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [url, enabled])
  return { html, failed }
}

function HtmlThumbnail({ url, title }: { url: string; title: string }) {
  const container = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)
  const [scale, setScale] = useState(0.4)
  const { html } = usePreviewSource(url, visible)

  useEffect(() => {
    const element = container.current
    if (!element || visible) return
    if (typeof IntersectionObserver !== 'function') {
      const frame = requestAnimationFrame(() => setVisible(true))
      return () => cancelAnimationFrame(frame)
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true)
          observer.disconnect()
        }
      },
      { rootMargin: '200px' }
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [visible])

  useEffect(() => {
    const element = container.current
    if (!element) return
    const resize = () => {
      if (element.clientWidth > 0) setScale(element.clientWidth / 600)
    }
    resize()
    if (typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return (
    <span
      ref={container}
      aria-hidden
      className="pointer-events-none absolute inset-0 block overflow-hidden"
    >
      {html ? (
        <iframe
          title={`Card preview of ${title}`}
          srcDoc={html}
          sandbox=""
          referrerPolicy="no-referrer"
          tabIndex={-1}
          aria-hidden
          width={600}
          height={800}
          scrolling="no"
          style={{ transform: `scale(${scale})`, transformOrigin: 'top left' }}
          className="pointer-events-none absolute top-0 left-0 border-0 bg-white"
        />
      ) : null}
    </span>
  )
}

function HtmlPreview({ url, title }: { url: string; title: string }) {
  const { html, failed } = usePreviewSource(url)
  if (!html)
    return (
      <p role="status" className="type-body text-[var(--stone)]">
        {failed
          ? 'Preview unavailable. Download the original to view it.'
          : 'Loading preview…'}
      </p>
    )
  return (
    <iframe
      title={`Preview of ${title}`}
      srcDoc={html}
      sandbox=""
      referrerPolicy="no-referrer"
      className="mx-auto block h-full min-h-[65dvh] w-full max-w-[600px] border-0 bg-white"
    />
  )
}

export function LibraryGrid({
  cards,
  canDelete = false
}: {
  cards: LibraryCard[]
  canDelete?: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [selected, setSelected] = useState<number | null>(null)
  const deletion = useCatalogDeletion(() => setSelected(null))
  const visibleCards = cards.filter((card) => !deletion.hidden.has(card.id))
  const chosen = selected === null ? null : visibleCards[selected]

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (chosen && !element.open) element.showModal()
    if (!chosen && element.open) element.close()
  }, [chosen])

  const move = (step: number) =>
    setSelected((current) =>
      current === null
        ? current
        : Math.min(visibleCards.length - 1, Math.max(0, current + step))
    )

  return (
    <>
      {deletion.notice}
      <ul
        hidden={!visibleCards.length}
        className="grid grid-cols-2 gap-x-5 gap-y-8 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5"
      >
        {visibleCards.map((card, index) => (
          <li key={card.id} className="relative min-w-0">
            <button
              type="button"
              onClick={() => setSelected(index)}
              className="group block w-full cursor-pointer text-left"
            >
              <span className="block rounded-[var(--radius-md)] ring-[var(--forest)] group-hover:ring-2">
                <Thumb card={card} eager={index < 8} />
              </span>
              <span className="type-body-strong mt-3 line-clamp-2 break-words">
                {card.title}
              </span>
              <span className="type-caption mt-1 line-clamp-1 break-words text-[var(--stone)]">
                {card.status ?? card.meta}
              </span>
            </button>
            {canDelete ? (
              <button
                type="button"
                aria-label={`Delete ${card.title}`}
                disabled={deletion.busy}
                onClick={() => deletion.request(card)}
                className="absolute top-2 right-2 z-10 inline-flex size-9 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--white)] text-[var(--stone)] hover:text-red-700 disabled:opacity-40"
              >
                <Trash2 size={16} aria-hidden />
              </button>
            ) : null}
            {card.canRetry ? (
              <span className="type-caption mt-2 flex flex-wrap gap-2">
                <CatalogRetry id={card.id} />
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        onCancel={(event) => {
          event.preventDefault()
          setSelected(null)
        }}
        onClose={() => setSelected(null)}
        onClick={(event) => {
          if (event.target === event.currentTarget) setSelected(null)
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') move(-1)
          if (event.key === 'ArrowRight') move(1)
        }}
        className="m-auto h-[90dvh] max-h-[60rem] w-[calc(100%_-_2rem)] max-w-[68rem] flex-col overflow-hidden rounded-[var(--radius-lg)] border-0 bg-[var(--white)] p-0 text-[var(--ink)] shadow-xl backdrop:bg-black/40 open:flex"
      >
        {chosen ? (
          <>
            <header className="flex items-center justify-between gap-2 px-5 py-3">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  className={iconButton}
                  aria-label="Previous email"
                  disabled={selected === 0}
                  onClick={() => move(-1)}
                >
                  <ChevronLeft size={20} aria-hidden />
                </button>
                <button
                  type="button"
                  className={iconButton}
                  aria-label="Next email"
                  disabled={selected === visibleCards.length - 1}
                  onClick={() => move(1)}
                >
                  <ChevronRight size={20} aria-hidden />
                </button>
              </div>
              <button
                type="button"
                className={iconButton}
                aria-label="Close"
                onClick={() => setSelected(null)}
              >
                <X size={20} aria-hidden />
              </button>
            </header>
            <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_24rem] lg:overflow-hidden">
              <div className="bg-[var(--mist)] p-5 lg:overflow-y-auto">
                {chosen.htmlPreview ? (
                  <HtmlPreview
                    key={chosen.id}
                    title={chosen.title}
                    url={chosen.htmlPreview}
                  />
                ) : chosen.thumb ? (
                  // eslint-disable-next-line @next/next/no-img-element -- private stored preview, no image optimization required
                  <img
                    key={chosen.id}
                    src={chosen.thumb}
                    alt={`Preview of ${chosen.title}`}
                    className="mx-auto block h-auto w-full max-w-[600px] rounded-[var(--radius-sm)]"
                  />
                ) : (
                  <div className="flex h-full min-h-[40dvh] items-center justify-center text-[var(--stone)]">
                    <Mail size={36} strokeWidth={1.5} aria-hidden />
                  </div>
                )}
              </div>
              <aside
                aria-label="Email details"
                className="flex flex-col gap-6 p-6 lg:overflow-y-auto"
              >
                <div className="flex flex-col gap-2">
                  <h2 id={titleId} className="type-heading break-words">
                    {chosen.title}
                  </h2>
                  <p className="type-caption break-words text-[var(--stone)]">
                    {chosen.status ?? chosen.meta}
                  </p>
                </div>
                {chosen.summary ? (
                  <p className="type-body break-words">{chosen.summary}</p>
                ) : null}
                {chosen.matches.length ? (
                  <Section title="Why it matches">
                    {chosen.matches.join(', ')}
                  </Section>
                ) : null}
                {chosen.useWhen.length ? (
                  <Section title="Use when">
                    <ul className="flex list-disc flex-col gap-1 pl-5">
                      {chosen.useWhen.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  </Section>
                ) : null}
                {chosen.keywords.length ? (
                  <Section title="Keywords">
                    {chosen.keywords.join(', ')}
                  </Section>
                ) : null}
                {chosen.facts.length ? (
                  <dl className="type-caption grid grid-cols-[7rem_minmax(0,1fr)] gap-x-4 gap-y-2">
                    {chosen.facts.map((fact) => (
                      <div key={fact.label} className="contents">
                        <dt className="text-[var(--stone)]">{fact.label}</dt>
                        <dd className="break-words">{fact.value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
                <div className="mt-auto flex flex-wrap items-center gap-2">
                  {canDelete ? (
                    <button
                      type="button"
                      onClick={() => deletion.request(chosen)}
                      disabled={deletion.busy}
                      className={buttonClasses('quiet')}
                    >
                      <Trash2 size={16} aria-hidden /> Delete
                    </button>
                  ) : null}
                  {chosen.download ? (
                    <a
                      href={chosen.download}
                      className={buttonClasses('outline', 'row')}
                    >
                      Download
                    </a>
                  ) : null}
                  {chosen.figma ? (
                    <a
                      href={chosen.figma}
                      target="_blank"
                      rel="noreferrer"
                      className={buttonClasses('quiet')}
                    >
                      Open in Figma
                    </a>
                  ) : null}
                  {chosen.canRetry ? <CatalogRetry id={chosen.id} /> : null}
                </div>
                <p className="type-caption break-words text-[var(--stone)]">
                  {chosen.file}
                </p>
              </aside>
            </div>
          </>
        ) : null}
      </dialog>
      {deletion.confirmation}
    </>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="type-caption flex flex-col gap-1">
      <h3 className="font-semibold">{title}</h3>
      <div className="break-words text-[var(--stone)]">{children}</div>
    </div>
  )
}
