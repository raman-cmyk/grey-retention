'use client'
import { useState } from 'react'
import Image from 'next/image'

export function ReplicaComparison({
  html,
  reference
}: {
  html: string
  reference?: { html: string | null; image: string | null } | null
}) {
  const [width, setWidth] = useState<600 | 375>(600)
  const pane = (title: string, source: string | null, image: string | null) => (
    <section className="min-w-0 space-y-3" aria-label={title}>
      <h3 className="text-sm font-semibold">{title}</h3>
      <div className="overflow-auto bg-[var(--mist)] p-2">
        {source ? (
          <iframe
            title={title}
            srcDoc={source}
            sandbox=""
            referrerPolicy="no-referrer"
            style={{
              width,
              height: 720,
              maxWidth: 'none',
              border: 0,
              display: 'block',
              margin: '0 auto',
              background: 'white'
            }}
          />
        ) : image ? (
          <Image
            src={image}
            width={width}
            height={1200}
            unoptimized
            alt="Original reference email"
            referrerPolicy="no-referrer"
            style={{
              width,
              height: 'auto',
              maxWidth: 'none',
              margin: '0 auto'
            }}
          />
        ) : null}
      </div>
    </section>
  )
  return (
    <div className="space-y-4">
      <div className="flex gap-3" role="group" aria-label="Email preview width">
        <button
          type="button"
          aria-pressed={width === 600}
          onClick={() => setWidth(600)}
          className="rounded-lg border border-[var(--stone)] px-4 py-2 text-sm font-semibold"
        >
          Desktop
        </button>
        <button
          type="button"
          aria-pressed={width === 375}
          onClick={() => setWidth(375)}
          className="rounded-lg border border-[var(--stone)] px-4 py-2 text-sm font-semibold"
        >
          Phone
        </button>
      </div>
      <div className={`grid gap-6 ${reference ? 'xl:grid-cols-2' : ''}`}>
        {reference ? pane('Reference', reference.html, reference.image) : null}
        {pane('Your brand', html, null)}
      </div>
    </div>
  )
}
