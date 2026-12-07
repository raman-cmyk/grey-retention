import type { Route } from 'next'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { EmptyState } from '@/components/gros/states'
import type { TemplateSummary } from './data'
import { TemplateChip } from './ui-status'

/**
 * POP-001: the admin's popup library: each design's title, category and
 * state, Open, and one button to add a new one. Brand owners see only the
 * published ones.
 */

export function AdminPopupList({
  templates
}: {
  templates: TemplateSummary[]
}) {
  if (templates.length === 0)
    return (
      <EmptyState
        title="No popup designs yet"
        action={<ButtonLink href="/admin/popups/new" label="New template" />}
      />
    )
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-[var(--space-4)]">
        <h2 className="type-heading">Popup templates</h2>
        <ButtonLink href="/admin/popups/new" label="New template" size="row" />
      </div>
      <ul
        aria-label="Popup templates"
        className="gros-rows mt-[var(--space-5)] flex flex-col"
      >
        {templates.map((t) => (
          <li
            key={t.id}
            className="gros-row flex flex-wrap items-center rounded-[var(--radius-md)]"
          >
            <div className="gros-row-words flex flex-1 flex-col gap-[var(--space-1)]">
              <p className="type-body-strong break-words">{t.title}</p>
              <p className="type-caption break-words text-[var(--stone)]">
                {t.category}
              </p>
            </div>
            <TemplateChip status={t.status} />
            <ButtonLink
              href={`/admin/popups/${t.id}` as Route}
              label="Open"
              kind="outline"
              size="row"
            />
          </li>
        ))}
      </ul>
    </Card>
  )
}
