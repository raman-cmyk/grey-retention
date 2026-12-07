import { LayoutTemplate } from 'lucide-react'
import type { Route } from 'next'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { ListRow, RowList } from '@/components/gros/list-row'
import { EmptyState } from '@/components/gros/states'
import type { TemplateSummary } from './data'

/**
 * POP-001: the admin's popup library: every template with its status and
 * versions, and the way to add one. Brand owners see only published ones.
 */

export const templateStatusWords = {
  draft: 'Draft (brand owners do not see it)',
  published: 'Published',
  archived: 'Archived'
} as const

export function AdminPopupList({
  templates
}: {
  templates: TemplateSummary[]
}) {
  if (templates.length === 0)
    return (
      <EmptyState
        title="No popup templates yet"
        action={<ButtonLink href="/admin/popups/new" label="Add a template" />}
      />
    )
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-[var(--space-4)]">
        <div className="flex flex-col gap-[var(--space-1)]">
          <h2 className="type-title">Popup templates</h2>
          <p className="type-body text-[var(--stone)]">
            Brand owners pick a published style and GROS makes it theirs. Their
            popups keep the version they started from.
          </p>
        </div>
        <ButtonLink href="/admin/popups/new" label="Add a template" />
      </div>
      <div className="mt-[var(--space-6)]">
        <RowList label="Popup templates">
          {templates.map((t) => (
            <ListRow
              key={t.id}
              wrap
              thumbnail={
                <span
                  aria-hidden
                  className="gros-thumb flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--mist)] text-[var(--stone)]"
                >
                  <LayoutTemplate size={18} />
                </span>
              }
              title={t.title}
              details={[
                templateStatusWords[t.status],
                t.publishedVersion
                  ? `Live version ${t.publishedVersion} of ${t.latestVersion}`
                  : `${t.latestVersion} saved version${t.latestVersion === 1 ? '' : 's'}`,
                t.category,
                `Updated ${new Date(t.updatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`
              ]}
              end={
                <ButtonLink
                  href={`/admin/popups/${t.id}` as Route}
                  label="Open"
                  kind="outline"
                  size="row"
                />
              }
            />
          ))}
        </RowList>
      </div>
    </Card>
  )
}
