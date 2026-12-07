'use client'

import { ChevronDown } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * POP-001: a long section folded behind its title and a one-line summary,
 * so the first screen stays short. The whole header is one button with
 * `aria-expanded`; the content keeps its state while closed (it is only
 * hidden), so nothing typed is lost by folding.
 */
export function Disclosure({
  title,
  summary,
  defaultOpen = false,
  children
}: {
  title: string
  /** One line saying what is inside, shown while closed and open. */
  summary?: string
  defaultOpen?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  const id = useId()
  return (
    <div className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full cursor-pointer items-center gap-[var(--space-4)] rounded-[var(--radius-md)] py-[var(--space-1)] text-left"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-[var(--space-1)]">
          <span className="type-heading">{title}</span>
          {summary ? (
            <span className="type-caption text-[var(--stone)]">{summary}</span>
          ) : null}
        </span>
        <ChevronDown
          aria-hidden
          size={22}
          strokeWidth={2}
          className={cn('shrink-0 text-[var(--stone)]', open && 'rotate-180')}
        />
      </button>
      <div id={id} hidden={!open} className="pt-[var(--space-5)]">
        {children}
      </div>
    </div>
  )
}
