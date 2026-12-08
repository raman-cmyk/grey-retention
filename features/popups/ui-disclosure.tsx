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
  open: controlled,
  onOpenChange,
  id: anchor,
  children
}: {
  title: string
  /** One line saying what is inside, shown while closed and open. */
  summary?: string
  defaultOpen?: boolean
  /** Opened and closed by the page (with `onOpenChange`). */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** An anchor the page can scroll to. */
  id?: string
  children: ReactNode
}) {
  const [own, setOwn] = useState(defaultOpen)
  const open = controlled ?? own
  const setOpen = (next: boolean) => {
    setOwn(next)
    onOpenChange?.(next)
  }
  const id = useId()
  return (
    <div id={anchor} className="flex scroll-mt-[var(--space-5)] flex-col">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="flex w-full cursor-pointer items-center gap-[var(--space-4)] rounded-[var(--radius-md)] py-[var(--space-1)] text-left"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-[var(--space-1)]">
          <span className="type-body-strong">{title}</span>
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
