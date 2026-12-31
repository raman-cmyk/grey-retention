'use client'

import { NavigationLink as Link } from '@/components/gros/navigation-link'
import type { Route } from 'next'
import { ChevronLeft, ChevronRight, Monitor, Smartphone, X } from 'lucide-react'
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { buttonClasses } from '@/components/gros/button'
import { ActionAnswers } from '@/components/gros/action'
import {
  emailTypeName,
  type LibraryItem
} from '@/features/library/reference-library/model'
import { emailPreview } from '@/lib/email-preview'
import { hoverPreview, hoverPreviewMessage } from './hover-preview'

export type GalleryEmail = {
  email: LibraryItem
  date: string
  action: ReactNode
  help: string | null
  brandHref: Route | null
}

const iconButton =
  'inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-[var(--mist)] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-30 disabled:cursor-not-allowed'

/**
 * One viewer for the visible results: reading never loses the collection.
 * `row` (INS-BRK-001) lays the cards out in one sliding row at the grid's
 * card size, six to a view, moved a view at a time with the arrows.
 */
export function EmailGallery({
  items,
  row
}: {
  items: GalleryEmail[]
  /** One sliding row, named for screen readers: "Latest emails from Acme". */
  row?: { label: string; caption: ReactNode }
}) {
  const [selected, setSelected] = useState<number | null>(null)
  const track = useRef<HTMLUListElement>(null)
  const [ends, setEnds] = useState({ start: true, end: items.length <= 6 })
  const measure = () => {
    const el = track.current
    if (!el) return
    setEnds({
      start: el.scrollLeft <= 4,
      end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4
    })
  }
  useEffect(() => {
    if (!row) return
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [row])
  const slide = (by: 1 | -1) => {
    const el = track.current
    if (!el) return
    // A whole view of cards at a time; reduced motion jumps instead.
    const reduce = window.matchMedia?.(
      '(prefers-reduced-motion: reduce)'
    ).matches
    el.scrollBy({
      left: by * (el.clientWidth + 16),
      behavior: reduce ? 'auto' : 'smooth'
    })
  }
  const [device, setDevice] = useState<'desktop' | 'phone'>('desktop')
  const dialog = useRef<HTMLDialogElement>(null)
  const previewPane = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const chosen = selected === null ? null : items[selected]
  useEffect(() => {
    const el = dialog.current
    if (!el) return
    if (chosen && !el.open) el.showModal()
    else if (!chosen && el.open) el.close()
  }, [chosen])
  useEffect(() => {
    if (previewPane.current) previewPane.current.scrollTop = 0
  }, [chosen?.email.id, chosen?.email.source])
  const move = (by: number) =>
    setSelected((index) =>
      index === null
        ? null
        : Math.min(items.length - 1, Math.max(0, index + by))
    )
  return (
    <>
      {row ? (
        <div
          className={`mb-2 flex items-center gap-4 ${row.caption ? 'justify-between' : 'justify-end'}`}
        >
          {row.caption ? (
            <div className="type-caption text-[var(--stone)]">
              {row.caption}
            </div>
          ) : null}
          <div className="flex items-center gap-1">
            <button
              type="button"
              className={iconButton}
              aria-label={`Earlier view: ${row.label}`}
              disabled={ends.start}
              onClick={() => slide(-1)}
            >
              <ChevronLeft size={20} aria-hidden />
            </button>
            <button
              type="button"
              className={iconButton}
              aria-label={`Next emails: ${row.label}`}
              disabled={ends.end}
              onClick={() => slide(1)}
            >
              <ChevronRight size={20} aria-hidden />
            </button>
          </div>
        </div>
      ) : null}
      <ul
        ref={track}
        aria-label={row?.label ?? 'Latest emails'}
        onScroll={row ? measure : undefined}
        className={
          row
            ? 'flex snap-x snap-mandatory [scrollbar-width:none] gap-4 overflow-x-auto [&::-webkit-scrollbar]:hidden'
            : 'grid grid-cols-1 gap-x-4 gap-y-7 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6'
        }
      >
        {items.map(({ email, date, action }, index) => (
          <li
            key={`${email.source}-${email.id}`}
            className={
              row
                ? 'w-full min-w-0 flex-none snap-start sm:w-[calc((100%_-_1rem)/2)] md:w-[calc((100%_-_2rem)/3)] lg:w-[calc((100%_-_3rem)/4)] xl:w-[calc((100%_-_5rem)/6)]'
                : 'min-w-0'
            }
          >
            <Thumbnail
              email={email}
              eager={index < 6}
              framed={!!row}
              open={() => {
                setSelected(index)
              }}
            />
            <div className="mt-4 flex flex-col items-start gap-2">
              <button
                type="button"
                onClick={() => setSelected(index)}
                className="type-body-strong min-h-11 cursor-pointer text-left break-words hover:underline focus-visible:outline-2 focus-visible:outline-offset-4"
              >
                {email.title}
              </button>
              <p className="type-caption break-words text-[var(--stone)]">
                {[
                  email.from,
                  email.format === 'design' ? 'Design' : 'Text',
                  email.emailType && email.emailType !== 'other'
                    ? emailTypeName(email.emailType)
                    : '',
                  date,
                  email.source === 'import' ? 'Added by you' : '',
                  email.sample ? 'Sample' : ''
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {email.note ? (
                <p className="type-caption break-words">
                  Why we picked it: {email.note}
                </p>
              ) : null}
              {action ? <ActionAnswers>{action}</ActionAnswers> : null}
            </div>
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
          if (event.key === 'ArrowLeft') {
            event.preventDefault()
            move(-1)
          }
          if (event.key === 'ArrowRight') {
            event.preventDefault()
            move(1)
          }
        }}
        className="m-auto h-[90dvh] max-h-[60rem] w-[calc(100%_-_2rem)] max-w-[70rem] flex-col overflow-hidden rounded-[var(--radius-md)] border-0 bg-[var(--white)] p-0 text-[var(--ink)] shadow-xl backdrop:bg-black/40 open:flex"
      >
        {chosen ? (
          <>
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-5 py-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className={iconButton}
                  aria-label="Previous email"
                  disabled={selected === 0}
                  onClick={() => move(-1)}
                >
                  <ChevronLeft size={20} aria-hidden />
                </button>
                <p className="type-caption tabular-nums" aria-live="polite">
                  {selected! + 1} of {items.length}
                </p>
                <button
                  type="button"
                  className={iconButton}
                  aria-label="Next email"
                  disabled={selected === items.length - 1}
                  onClick={() => move(1)}
                >
                  <ChevronRight size={20} aria-hidden />
                </button>
              </div>
              <div
                role="group"
                aria-label="Preview width"
                className="flex items-center gap-1"
              >
                <button
                  type="button"
                  aria-pressed={device === 'desktop'}
                  onClick={() => setDevice('desktop')}
                  className={`${iconButton} ${device === 'desktop' ? 'bg-[var(--mist)]' : ''}`}
                  aria-label="Desktop preview"
                >
                  <Monitor size={19} aria-hidden />
                </button>
                <button
                  type="button"
                  aria-pressed={device === 'phone'}
                  onClick={() => setDevice('phone')}
                  className={`${iconButton} ${device === 'phone' ? 'bg-[var(--mist)]' : ''}`}
                  aria-label="Phone preview"
                >
                  <Smartphone size={19} aria-hidden />
                </button>
              </div>
              <button
                type="button"
                className={iconButton}
                aria-label="Close email"
                onClick={() => setSelected(null)}
              >
                <X size={20} aria-hidden />
              </button>
            </header>
            <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_18rem] lg:overflow-hidden">
              <div
                ref={previewPane}
                className="min-h-[50dvh] bg-[var(--mist)] px-3 py-4 lg:min-h-0 lg:overflow-y-auto"
              >
                <div
                  key={`${chosen.email.source}-${chosen.email.id}`}
                  className="mx-auto h-full min-h-[50dvh] max-w-full bg-white"
                  style={{ width: device === 'phone' ? 375 : 600 }}
                >
                  {chosen.email.original ? (
                    <iframe
                      title={`Full email: ${chosen.email.title}`}
                      sandbox=""
                      referrerPolicy="no-referrer"
                      srcDoc={chosen.email.original.html}
                      className="block h-full min-h-[50dvh] w-full border-0 bg-white"
                    />
                  ) : chosen.email.screenshot ? (
                    // eslint-disable-next-line @next/next/no-img-element -- private stored screenshot, no image optimization required
                    <img
                      src={chosen.email.screenshot.url}
                      alt={`Screenshot of ${chosen.email.title}`}
                      width={chosen.email.screenshot.width}
                      height={chosen.email.screenshot.height}
                      className="block h-auto w-full"
                    />
                  ) : (
                    <div className="type-body p-7 break-words whitespace-pre-wrap">
                      {chosen.email.text}
                    </div>
                  )}
                </div>
              </div>
              <aside
                className="flex flex-col items-start gap-5 p-6 lg:overflow-y-auto"
                aria-label="Email details"
              >
                <div>
                  <p className="type-caption mb-2 break-words text-[var(--stone)]">
                    {chosen.email.from}
                  </p>
                  <h2 id={titleId} className="type-heading break-words">
                    {chosen.email.title}
                  </h2>
                </div>
                <dl className="type-caption grid gap-3 text-[var(--stone)]">
                  <div>
                    <dt>
                      {chosen.email.source === 'catalog' ? 'Added' : 'Received'}
                    </dt>
                    <dd className="mt-1 text-[var(--ink)]">
                      {chosen.date || 'Date unavailable'}
                    </dd>
                  </div>
                  <div>
                    <dt>Format</dt>
                    <dd className="mt-1 text-[var(--ink)]">
                      {chosen.email.format === 'design'
                        ? 'Designed email'
                        : 'Text email'}
                    </dd>
                  </div>
                  {chosen.email.sample || chosen.email.source === 'catalog' ? (
                    <div>
                      <dt>Source</dt>
                      <dd>
                        {chosen.email.sample ? 'Sample email' : 'Email library'}
                      </dd>
                    </div>
                  ) : null}
                </dl>
                {chosen.email.note ? (
                  <div>
                    <h3 className="type-body-strong">Why we picked it</h3>
                    <p className="type-body mt-2 break-words text-[var(--stone)]">
                      {chosen.email.note}
                    </p>
                  </div>
                ) : null}
                {chosen.action ? (
                  <div className="sticky bottom-0 z-10 flex w-full flex-col items-start gap-3 bg-[var(--white)] py-3">
                    <ActionAnswers key={chosen.email.id}>
                      {chosen.action}
                    </ActionAnswers>
                    {chosen.help ? (
                      <p className="type-caption text-[var(--stone)]">
                        {chosen.help}
                      </p>
                    ) : null}
                  </div>
                ) : chosen.help ? (
                  <p className="type-caption text-[var(--stone)]">
                    {chosen.help}
                  </p>
                ) : null}
                {chosen.brandHref ? (
                  <Link
                    href={chosen.brandHref}
                    className="type-caption text-[var(--forest)] underline underline-offset-4"
                  >
                    More from this brand
                  </Link>
                ) : null}
                {!chosen.email.original ? (
                  <p className="type-caption text-[var(--stone)]">
                    {chosen.email.screenshot
                      ? 'Showing the captured email.'
                      : 'Original design unavailable. Showing its saved text.'}
                  </p>
                ) : null}
                <button
                  type="button"
                  className={`${buttonClasses('quiet', 'row')} mt-auto`}
                  onClick={() => setSelected(null)}
                >
                  Back to results
                </button>
              </aside>
            </div>
          </>
        ) : null}
      </dialog>
    </>
  )
}

/** Browse at 660 × 1980; hover reveals the rest without opening the viewer. */
function Thumbnail({
  email,
  open,
  eager,
  framed = false
}: {
  email: LibraryItem
  open: () => void
  eager: boolean
  /** On a white section the card needs a visible edge (INS-BRK-001). */
  framed?: boolean
}) {
  const container = useRef<HTMLButtonElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const fallback = useRef<HTMLDivElement>(null)
  const hovered = useRef(false)
  const animation = useRef<Animation | null>(null)
  const [scale, setScale] = useState(0.5)
  const [visible, setVisible] = useState(eager)
  const original = useMemo(
    () => (email.original ? hoverPreview(email.original.html) : null),
    [email.original]
  )
  const startPreview = () => {
    if (!hovered.current) return
    frame.current?.contentWindow?.postMessage(
      { type: hoverPreviewMessage, active: true },
      '*'
    )
    const content = fallback.current
    const card = container.current
    if (
      !content ||
      !card ||
      animation.current ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    )
      return
    const distance = Math.max(0, content.scrollHeight - card.clientHeight)
    if (!distance || typeof content.animate !== 'function') return
    const speed = email.screenshot
      ? 90 * (card.clientWidth / email.screenshot.width)
      : 30
    animation.current = content.animate(
      [
        { transform: 'translateY(0)' },
        { transform: `translateY(-${distance}px)` }
      ],
      {
        duration: (distance / speed) * 1000,
        easing: 'linear',
        fill: 'forwards'
      }
    )
  }
  const stopPreview = () => {
    hovered.current = false
    animation.current?.cancel()
    animation.current = null
    frame.current?.contentWindow?.postMessage(
      { type: hoverPreviewMessage, active: false },
      '*'
    )
  }
  useEffect(() => {
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const stop = () => {
      hovered.current = false
      animation.current?.cancel()
      animation.current = null
    }
    motion?.addEventListener('change', stop)
    document.addEventListener('visibilitychange', stop)
    return () => {
      stop()
      motion?.removeEventListener('change', stop)
      document.removeEventListener('visibilitychange', stop)
    }
  }, [])
  useEffect(() => {
    if (visible) return
    const el = container.current
    if (!el) return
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
    observer.observe(el)
    return () => observer.disconnect()
  }, [visible])
  useEffect(() => {
    const el = container.current
    if (!el || !email.original) return
    const resize = () =>
      setScale(Math.max(0.1, Math.min(1, el.clientWidth / emailPreview.width)))
    resize()
    if (typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    return () => observer.disconnect()
  }, [email.original])
  return (
    <button
      ref={container}
      type="button"
      aria-label={`View full email: ${email.title}`}
      onPointerEnter={(event) => {
        if (event.pointerType === 'touch') return
        hovered.current = true
        setVisible(true)
        startPreview()
      }}
      onPointerLeave={stopPreview}
      onClick={() => {
        stopPreview()
        open()
      }}
      className={`group relative block aspect-[1/3] w-full cursor-pointer overflow-hidden rounded-[var(--radius-md)] bg-[var(--white)] text-left ring-1 focus-visible:outline-2 focus-visible:outline-offset-4 ${framed ? 'ring-[var(--line)]' : 'ring-black/5'}`}
    >
      {!visible && email.original ? (
        <span className="type-caption block p-4 text-[var(--stone)]">
          Loading preview…
        </span>
      ) : original ? (
        <iframe
          ref={frame}
          title={`Preview: ${email.title}`}
          sandbox={original.sandbox}
          referrerPolicy="no-referrer"
          srcDoc={original.html}
          onLoad={startPreview}
          loading="lazy"
          tabIndex={-1}
          aria-hidden
          width={emailPreview.width}
          height={emailPreview.height}
          style={{ transform: `scale(${scale})`, transformOrigin: 'top left' }}
          className="pointer-events-none absolute top-0 left-0 border-0 bg-white"
        />
      ) : (
        <div
          ref={fallback}
          className="pointer-events-none absolute inset-x-0 top-0"
        >
          {email.screenshot ? (
            // eslint-disable-next-line @next/next/no-img-element -- private stored screenshot, no image optimization required
            <img
              src={email.screenshot.url}
              alt={`Screenshot of ${email.title}`}
              loading="lazy"
              width={email.screenshot.width}
              height={email.screenshot.height}
              onLoad={startPreview}
              className="block h-auto w-full"
            />
          ) : (
            <div className="type-body p-7 break-words whitespace-pre-line text-[var(--ink-soft)]">
              {email.text}
            </div>
          )}
        </div>
      )}
      <span
        aria-hidden
        className="type-caption absolute right-3 bottom-3 rounded-full bg-[var(--forest)] px-4 py-2 text-white opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
      >
        Open email
      </span>
    </button>
  )
}
