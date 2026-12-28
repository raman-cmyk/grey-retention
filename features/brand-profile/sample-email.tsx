import { Card } from '@/components/gros/card'
import type { Known, KnownProduct } from './known'
import { Picture } from './parts'

/** White or ink, whichever reads on `hex` (WCAG relative luminance). */
export function textOn(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m?.[1]) return '#FFFFFF'
  const [r = 0, g = 0, b = 0] = [0, 2, 4].map((i) => {
    const c = parseInt(m[1]!.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#0F1410' : '#FFFFFF'
}

const ink = '#0F1410'

/**
 * A small sample email (UI-BRAND-8): the owner's own logo, main color, font
 * and best seller, so he sees what a change to Look does before any email
 * is made. It is a picture of the settings, not an email GROS wrote: the
 * words are his own one line and his product's name.
 */
export function SampleEmail({
  known,
  name,
  line,
  product
}: {
  known: Known
  name: string
  /** His brand in one line; empty when he has none yet. */
  line: string
  /** His best seller; null when no product was read. */
  product: KnownProduct | null
}) {
  const main = known.colors[0] ?? ink
  const heading = known.fonts.find((f) => /head/i.test(f.use)) ?? known.fonts[0]
  const family = heading ? `"${heading.family}", Georgia, serif` : undefined
  return (
    <Card label="Sample email">
      <div className="flex flex-col gap-[var(--space-5)]">
        <h2 className="type-heading">Sample email</h2>
        <div className="flex justify-center rounded-[var(--radius-md)] bg-[var(--mist)] p-[var(--space-5)]">
          <div className="flex w-full max-w-[300px] flex-col overflow-hidden rounded-[var(--radius-sm)] bg-[var(--white)]">
            <div className="flex h-[64px] items-center justify-center p-[var(--space-4)]">
              {known.logo.onLight ? (
                <Picture
                  image={{ url: known.logo.onLight, alt: `${name} logo` }}
                  className="max-h-full max-w-[160px] object-contain"
                />
              ) : (
                <span
                  className="type-body-strong"
                  style={{ color: main, fontFamily: family }}
                >
                  {name || 'Your brand'}
                </span>
              )}
            </div>
            <div className="flex h-[160px] items-center justify-center bg-[var(--mist)]">
              {product?.image ? (
                <Picture image={{ url: product.image, alt: '' }} />
              ) : null}
            </div>
            <div className="flex flex-col items-center gap-[var(--space-3)] p-[var(--space-5)] text-center">
              <p
                className="type-heading break-words"
                style={{ fontFamily: family }}
              >
                {product?.title ?? (name || 'Your best seller')}
              </p>
              {line ? (
                <p className="type-caption break-words text-[var(--ink-soft)]">
                  {line}
                </p>
              ) : null}
              <span
                className="type-caption mt-[var(--space-1)] rounded-[var(--radius-pill)] px-[var(--space-5)] py-[var(--space-3)] font-semibold"
                style={{ backgroundColor: main, color: textOn(main) }}
              >
                Shop now
              </span>
            </div>
          </div>
        </div>
        <p className="type-caption text-[var(--stone)]">
          {known.colors.length
            ? 'Your logo, main color and font, as an email shows them.'
            : 'No colors saved yet, so emails are black on white.'}
        </p>
      </div>
    </Card>
  )
}
