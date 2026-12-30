'use client'

import type { Route } from 'next'
import { useEffect, useRef, useState } from 'react'
import { ButtonLink } from '@/components/gros/button'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { EmptyState } from '@/components/gros/states'
import { cn } from '@/lib/utils'
import type { AdminTemplate } from './admin-pictures'
import { bareDocument } from './bare-document'
import { PreviewThumb } from './preview-frame'
import { TemplateChip } from './ui-status'

/**
 * POP-001, POP-LIB-100: the admin's popup library, each design as a picture
 * that opens it, by kind. Only what brand owners cannot see carries a state.
 */

const kinds = [
  ['all', 'All'],
  ['game', 'Games'],
  ['questions', 'Questions'],
  ['simple', 'Simple']
] as const

export function AdminPopupList({ templates }: { templates: AdminTemplate[] }) {
  const [kind, setKind] = useState<(typeof kinds)[number][0]>('all')
  if (templates.length === 0)
    return (
      <EmptyState
        title="No popup designs yet"
        action={<ButtonLink href="/admin/popups/new" label="New template" />}
      />
    )
  const of = (id: typeof kind) =>
    id === 'all' ? templates : templates.filter((t) => t.kind === id)
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-[var(--space-4)]">
        <div
          role="group"
          aria-label="Kinds of popup"
          className="flex flex-wrap gap-[var(--space-2)]"
        >
          {kinds
            .filter(([id]) => of(id).length > 0)
            .map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={kind === id}
                onClick={() => setKind(id)}
                className={cn(
                  'type-body-strong inline-flex h-[var(--control-sm)] cursor-pointer items-center rounded-[var(--radius-pill)] px-[var(--space-5)]',
                  kind === id
                    ? 'bg-[var(--forest)] text-[var(--white)]'
                    : 'bg-[var(--white)] text-[var(--ink)]'
                )}
              >
                {label} {of(id).length}
              </button>
            ))}
        </div>
        <ButtonLink href="/admin/popups/new" label="New template" />
      </div>
      <ul
        aria-label="Popup templates"
        className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,260px),1fr))] gap-[var(--space-6)]"
      >
        {of(kind).map((t) => (
          <li key={t.id}>
            <Link
              href={`/admin/popups/${t.id}` as Route}
              aria-label={`Open ${t.title}`}
              className="flex flex-col gap-[var(--space-3)] rounded-[var(--radius-md)]"
            >
              <Picture document={t.picture} title={t.title} />
              <span className="flex items-start justify-between gap-[var(--space-3)] px-1">
                <span className="min-w-0">
                  <span className="type-body-strong block break-words">
                    {t.title}
                  </span>
                  <span className="type-caption block break-words text-[var(--stone)]">
                    {t.category}
                  </span>
                </span>
                {t.status === 'published' ? null : (
                  <TemplateChip status={t.status} />
                )}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}

const height = 240

/** Drawn once it is near the screen: the library has dozens of popups. */
function Picture({ document, title }: { document: string; title: string }) {
  const box = useRef<HTMLSpanElement>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    if (!box.current) return
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return
        setNear(true)
        seen.disconnect()
      },
      { rootMargin: '400px' }
    )
    seen.observe(box.current)
    return () => seen.disconnect()
  }, [])
  return (
    <span
      ref={box}
      className="block overflow-hidden rounded-[var(--radius-md)] bg-[var(--white)]"
      style={{ height }}
    >
      {near && document ? (
        <PreviewThumb
          document={bareDocument(document)}
          title={`${title} preview`}
          height={height}
          viewportWidth={700}
          viewportHeight={600}
        />
      ) : null}
    </span>
  )
}
