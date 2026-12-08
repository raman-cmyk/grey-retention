import type { ReactNode } from 'react'

/** Settings share one surface; each group keeps its own accessible region. */
export function Card({
  label,
  children
}: {
  label?: string
  size?: 'large' | 'small'
  children: ReactNode
}) {
  return (
    <section aria-label={label} className="min-w-0 scroll-mt-6">
      {children}
    </section>
  )
}
