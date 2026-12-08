'use client'

import { useState } from 'react'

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
  logo
}: {
  name: string
  domain: string
  logo: string | null
}) {
  const sources = [logo, iconFor(domain)].filter(
    (s): s is string => !!s && s.startsWith('https://')
  )
  const [tried, setTried] = useState(0)
  const src = sources[tried]
  const next = () => setTried((n) => n + 1)
  return (
    <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-md)] border border-[var(--line)] bg-[var(--white)]">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- the brand's own logo or site icon, small and as found
        <img
          key={src}
          src={src}
          alt=""
          referrerPolicy="no-referrer"
          className={
            src === logo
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
