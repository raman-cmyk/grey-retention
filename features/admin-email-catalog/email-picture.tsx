'use client'

import { Mail } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { emailPreview as drawn } from '@/lib/email-preview'

/** How one library email is shown: a stored picture, or its own HTML. */
export type EmailPicture = {
  title: string
  thumb: string | null
  /** Where its safe HTML is read, as `{ html }`. */
  htmlPreview: string | null
}

export function EmailThumb({
  card,
  eager,
  whole = false
}: {
  card: EmailPicture
  eager: boolean
  /** The email down to its last line, not only its top. */
  whole?: boolean
}) {
  // A frame never says it is shorter than it is drawn: a whole email starts low.
  const [height, setHeight] = useState<number>(whole ? 800 : drawn.height)
  // A picture knows its own height; HTML says it once it is drawn.
  const natural = whole && !!card.thumb && !card.htmlPreview
  return (
    <span
      className="relative block overflow-hidden rounded-[var(--radius-md)] bg-[var(--white)]"
      style={
        natural ? undefined : { aspectRatio: `${drawn.width} / ${height}` }
      }
    >
      {card.thumb ? (
        // eslint-disable-next-line @next/next/no-img-element -- private stored preview, no image optimization required
        <img
          src={card.thumb}
          alt=""
          loading={eager ? 'eager' : 'lazy'}
          // Never cut at the sides, also when it is shorter than its card.
          className="block h-auto w-full"
        />
      ) : (
        <span className="flex size-full items-center justify-center text-[var(--stone)]">
          <Mail size={28} strokeWidth={1.5} aria-hidden />
        </span>
      )}
      {card.htmlPreview ? (
        <HtmlThumbnail
          url={card.htmlPreview}
          title={card.title}
          height={height}
          onHeight={whole ? setHeight : undefined}
        />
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

function HtmlThumbnail({
  url,
  title,
  height,
  onHeight
}: {
  url: string
  title: string
  height: number
  /**
   * Told how tall the email is. The page can then look into the frame;
   * scripts, forms and links stay off in it all the same.
   */
  onHeight?: (height: number) => void
}) {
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
      if (element.clientWidth > 0) setScale(element.clientWidth / drawn.width)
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
          sandbox={onHeight ? 'allow-same-origin' : ''}
          onLoad={
            onHeight
              ? (event) => {
                  const page = event.currentTarget.contentDocument
                  const tall = page?.documentElement.scrollHeight
                  if (tall) onHeight(tall)
                }
              : undefined
          }
          referrerPolicy="no-referrer"
          tabIndex={-1}
          aria-hidden
          width={drawn.width}
          height={height}
          scrolling="no"
          style={{ transform: `scale(${scale})`, transformOrigin: 'top left' }}
          className="pointer-events-none absolute top-0 left-0 border-0 bg-white"
        />
      ) : null}
    </span>
  )
}

export function HtmlPreview({ url, title }: { url: string; title: string }) {
  const { html, failed } = usePreviewSource(url)
  if (!html)
    return (
      <p role="status" className="type-body text-[var(--stone)]">
        {failed
          ? 'This email could not be shown. Reload the page.'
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
