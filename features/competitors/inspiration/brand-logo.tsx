'use client'

import { useEffect, useRef, useState } from 'react'

/**
 * The icon service asked when a brand has no logo of its own, or its logo
 * will not load. Only the brand's public website is sent; no referrer.
 */
export function iconFor(domain: string) {
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`
}

/** Below this width an icon is the service's blank globe, not the brand's. */
const smallestIcon = 32

/**
 * A followed brand's logo (INS-BRK-001): the logo read from its home page,
 * else its site icon, else its first letter. A picture that fails to load,
 * or is the blank globe, moves on to the next.
 */
export function BrandLogo({
  name,
  domain,
  logo,
  size = 'md'
}: {
  name: string
  domain: string
  logo: string | null
  size?: 'sm' | 'md'
}) {
  const sources = [logo, iconFor(domain)].filter(
    (s): s is string => !!s && s.startsWith('https://')
  )
  const [tried, setTried] = useState(0)
  const picture = useRef<HTMLImageElement>(null)
  const src = sources[tried]
  const next = () => setTried((n) => (n === tried ? n + 1 : n))
  // An image may fail before React hydrates and attaches its event handlers.
  useEffect(() => {
    const img = picture.current
    if (
      src &&
      img?.complete &&
      (img.naturalWidth === 0 ||
        (src !== logo && img.naturalWidth < smallestIcon))
    ) {
      setTried((n) => (n === tried ? n + 1 : n))
    }
  }, [src, logo, tried])
  return (
    <div
      className={`flex shrink-0 items-center justify-center overflow-hidden border border-[var(--line)] bg-[var(--white)] ${size === 'sm' ? 'size-9 rounded-full' : 'size-14 rounded-[var(--radius-md)]'}`}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- the brand's own logo or site icon, small and as found
        <img
          key={src}
          ref={picture}
          src={src}
          alt=""
          referrerPolicy="no-referrer"
          className={
            size === 'sm'
              ? 'size-6 object-contain'
              : src === logo
                ? 'max-h-10 max-w-11 object-contain'
                : 'size-9 rounded-[var(--radius-sm)] object-contain'
          }
          onError={next}
          onLoad={(event) => {
            if (src !== logo && event.currentTarget.naturalWidth < smallestIcon)
              next()
          }}
        />
      ) : (
        <span aria-hidden className="type-heading text-[var(--stone)]">
          {name.trim().charAt(0).toUpperCase() || '?'}
        </span>
      )}
    </div>
  )
}
