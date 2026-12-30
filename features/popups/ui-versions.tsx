'use client'

import { usePressed } from '@/components/ui/use-pressed'
import { Button } from '@/components/gros/button'
import type { EditorTemplate } from './template-editor'

/**
 * POP-001: the saved versions of a template and what brand owners get.
 * Versions never change; Publish picks which one is in the gallery.
 */
export function statusLine(template: EditorTemplate) {
  if (template.status === 'archived')
    return 'Archived: brand owners do not see this style. Their popups keep working.'
  if (template.publishedVersion)
    return `Brand owners get version ${template.publishedVersion}. Popups made earlier keep their version until the owner upgrades.`
  return 'Not published: brand owners do not see this style yet.'
}

export function VersionList({
  template,
  pending,
  onPublish,
  onEdit
}: {
  template: EditorTemplate
  pending: boolean
  onPublish: (version: number) => void
  onEdit: (version: EditorTemplate['versions'][number]) => void
}) {
  const working = usePressed(pending)
  return (
    <ul
      className="flex flex-col gap-[var(--space-2)]"
      aria-label="Saved versions"
    >
      {template.versions.map((v) => {
        const live = template.publishedVersion === v.version
        return (
          <li
            key={v.version}
            className="flex flex-wrap items-center justify-between gap-[var(--space-3)] rounded-[var(--radius-md)] bg-[var(--mist)] px-[var(--space-5)] py-[var(--space-3)]"
          >
            <div className="flex min-w-0 flex-col gap-[var(--space-1)]">
              <p className="type-body-strong">
                Version {v.version}
                {live ? ' · Live for brand owners' : ''}
              </p>
              <p className="type-caption text-[var(--stone)]">
                {new Date(v.createdAt).toLocaleString('en-GB', {
                  dateStyle: 'medium',
                  timeStyle: 'short'
                })}
                {v.note ? ` · ${v.note}` : ''}
                {v.errors
                  ? ` · ${v.errors} ${v.errors === 1 ? 'error' : 'errors'}`
                  : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-[var(--space-2)]">
              <Button
                kind="quiet"
                label="Edit from this version"
                onClick={() => onEdit(v)}
              />
              {!live && template.status !== 'archived' ? (
                <Button
                  kind="outline"
                  size="row"
                  label={`Publish version ${v.version}`}
                  disabled={pending || v.errors > 0}
                  {...working(String(v.version))}
                  onClick={() => onPublish(v.version)}
                />
              ) : null}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
