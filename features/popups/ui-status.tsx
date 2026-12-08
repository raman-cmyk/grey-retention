import { cn } from '@/lib/utils'
import type { TemplateStatus } from './data'

/**
 * POP-001: a template's state as a pill with a dot and one word, in the
 * GROS status look. Draft: brand owners do not see it yet; Published: it
 * is in their gallery; Archived: hidden, popups made from it keep working.
 */
export const templateStatusWords: Record<TemplateStatus, string> = {
  draft: 'Draft',
  published: 'Published',
  archived: 'Archived'
}

const looks: Record<TemplateStatus, { pill: string; dot: string }> = {
  draft: {
    pill: 'bg-[var(--mist)] text-[var(--ink)]',
    dot: 'bg-[var(--lime)] gros-status-dot-ring'
  },
  published: {
    pill: 'bg-[var(--lime-soft)] text-[var(--forest)]',
    dot: 'bg-[var(--forest)]'
  },
  archived: {
    pill: 'bg-[var(--mist)] text-[var(--stone)]',
    dot: 'bg-[var(--stone)]'
  }
}

export function TemplateChip({ status }: { status: TemplateStatus }) {
  const look = looks[status]
  return (
    <span
      className={cn(
        'gros-status inline-flex shrink-0 items-center gap-[var(--space-2)] rounded-[var(--radius-pill)]',
        look.pill
      )}
    >
      <span
        aria-hidden
        className={cn('gros-status-dot rounded-[var(--radius-pill)]', look.dot)}
      />
      {templateStatusWords[status]}
    </span>
  )
}
