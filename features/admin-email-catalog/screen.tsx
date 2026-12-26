import type { Route } from 'next'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { Search } from 'lucide-react'
import { Button, buttonClasses } from '@/components/gros/button'
import { industryName } from '@/features/intelligence/taxonomy'
import { CatalogIntake, CatalogRefresh, CatalogRetry } from './intake-form'
import { LibraryGrid, type LibraryCard } from './library-grid'
import { FilterForm } from './filter-form'
import { catalogTitle } from './title'
import { FilterPill } from './filter-pill'
import { LibraryCounts } from './library-counts'
import {
  catalogAdminEndpoint,
  catalogFileKind,
  catalogPage,
  figmaLink,
  figmaTargetSchema
} from './contracts'
import { rowsPerPage, type CatalogCounts, type readCatalog } from './data'
import {
  activeCount,
  filterDefs,
  filterParams,
  originOptions,
  qualityOptions,
  type CatalogFilters as Filters,
  type FilterDef
} from './filters'
type Data = Awaited<ReturnType<typeof readCatalog>>
const words = (key: string) => key.replaceAll('_', ' ')

const explanations: Record<string, string> = {
  classifier_unavailable: 'Connect the label model to classify this email.',
  visual_classifier_unavailable:
    'Connect a label model that can read images and PDFs.',
  no_readable_email_content:
    'Upload a screenshot for image-only emails with remote artwork.',
  classification_uncertain: 'The source did not support reliable labels.',
  low_confidence: 'Low confidence. Review these labels.',
  figma_file_access: 'The connected Figma account could not open this file.',
  figma_rate_limited: 'Waiting for Figma’s rate limit.',
  figma_frame_missing: 'Figma did not find this frame.',
  figma_no_email_frames:
    'No email-sized frames found. Try a direct link to an email frame.',
  figma_too_many_frames:
    'Use a Figma page or section link to import a smaller batch.',
  figma_frame_unrenderable: 'Figma could not render this frame.',
  unreadable_image: 'This image could not be read.',
  unreadable_pdf: 'Use an unencrypted PDF of up to 20 pages and 3 MB.',
  ai_cap_reached: 'Waiting for the AI budget.',
  ai_rate_limited: 'Waiting for the AI provider.',
  unsupported_type: 'The file content does not match its email format.'
}

function reviewNote(job: Data['entries'][number]['job']) {
  const result = job?.result
  return result &&
    typeof result === 'object' &&
    !Array.isArray(result) &&
    typeof result.review === 'string'
    ? (explanations[result.review] ?? 'Needs review.')
    : null
}

function jobStatus(job: Data['entries'][number]['job']) {
  if (!job || job.status === 'queued' || job.status === 'retry_wait')
    return 'Queued'
  if (job.status === 'leased') return 'Processing'
  if (job.status === 'succeeded')
    return reviewNote(job) ? 'Needs review' : 'Ready'
  return 'Could not process'
}

function frameLink(row: Data['entries'][number]['row']) {
  const target = figmaTargetSchema.safeParse(row.source_data)
  return target.success ? figmaLink(target.data.file, target.data.node) : null
}

function linkTo(filters: Filters, page: number) {
  return `${catalogPage}?${filterParams(filters, page)}` as Route
}

function card(
  { row, job, match }: Data['entries'][number],
  canUpload: boolean
): LibraryCard {
  const labels = row.labels
  const source = `${catalogAdminEndpoint}&id=${row.id}`
  const note =
    reviewNote(job) ??
    (job?.last_error_code ? explanations[job.last_error_code] : null)
  const retry =
    canUpload && (job?.status === 'failed' || !!reviewNote(job)) && !labels
  const base = {
    id: row.id,
    file: row.title,
    thumb: row.preview_path ? `${source}&preview=1` : null,
    htmlPreview:
      row.source_path &&
      row.kind === 'upload' &&
      ['html', 'eml', 'text'].includes(
        catalogFileKind(String(row.source_data.name ?? row.title)) ?? ''
      )
        ? `${source}&view=html`
        : null,
    download: row.source_path ? source : null,
    figma: row.kind === 'figma_frame' ? frameLink(row) : null,
    canRetry: retry
  }
  if (!labels)
    return {
      ...base,
      title: catalogTitle(row),
      meta: '',
      status: note ?? jobStatus(job),
      summary: null,
      useWhen: [],
      keywords: [],
      matches: [],
      facts: []
    }
  const list = (values: string[]) => values.filter(Boolean).join(', ')
  const facts = [
    ['Niche', labels.nicheTags.join(' › ') || labels.niche],
    ['Products', list(labels.productTypes)],
    ['Audience', labels.audience],
    ['Price', words(labels.pricePoint)],
    ['Send', words(labels.sendType)],
    ['Angle', words(labels.angle)],
    ['Offer', labels.offer || words(labels.offerType)],
    ['Urgency', words(labels.urgency)],
    ['Season', words(labels.season)],
    ['Button', labels.primaryCta],
    ['Hero', words(labels.heroType)],
    ['Sections', labels.sections.map(words).join(' → ')],
    ['Mechanics', list(labels.mechanics.map(words))],
    ['Style', list(labels.visualStyle.map(words))],
    ['Tone', list(labels.tone)],
    ['Format', `${words(labels.format)}, ${labels.copyLength} copy`],
    ['Colours', labels.palette.join(' ')],
    ['Design', `${labels.designQuality}/5`],
    ['Quality', labels.qualityNote]
  ]
    .filter(([, value]) => value && value !== 'unknown' && value !== 'none')
    .map(([label, value]) => ({ label, value }))
  return {
    ...base,
    title: catalogTitle(row),
    meta: [
      labels.brand,
      words(labels.emailType),
      labels.occasion || labels.niche || industryName(labels.industry)
    ]
      .filter(Boolean)
      .join(' · '),
    status: note,
    summary: labels.summary || null,
    useWhen: labels.useWhen,
    keywords: labels.keywords,
    matches: match?.reasons ?? [],
    facts
  }
}

const field =
  'h-11 rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--white)] px-4 text-[15px]'

export function CatalogScreen({
  data,
  counts,
  filters,
  canUpload,
  figmaReady
}: {
  data: Data
  counts: CatalogCounts | null
  filters: Filters
  canUpload: boolean
  figmaReady: boolean
}) {
  const pages = Math.max(1, Math.ceil(data.total / rowsPerPage))
  const filtered = !!filters.q || activeCount(filters) > 0
  const moreCount = activeCount(filters, true)
  const select = (def: FilterDef) => (
    <FilterPill
      key={def.key}
      name={def.key}
      label={def.aria}
      all={def.all}
      value={filters.picks[def.key] ?? ''}
      options={def.options}
    />
  )
  const toolbar = (
    <FilterForm action={catalogPage}>
      <input type="hidden" name="view" value="email-library" />
      <div className="flex gap-3">
        <div
          className={`${field} flex min-w-0 flex-1 items-center gap-2 focus-within:border-[var(--forest)]`}
        >
          <Search size={18} aria-hidden className="text-[var(--stone)]" />
          <input
            type="search"
            name="q"
            aria-label="Search emails"
            defaultValue={filters.q}
            placeholder="Search, e.g. skincare product drop"
            className="min-w-0 flex-1 bg-transparent outline-none"
          />
        </div>
        <Button type="submit" kind="outline" size="row" label="Search" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <FilterPill
          name="source"
          label="Source"
          all="All sources"
          value={filters.origin ?? ''}
          options={originOptions}
        />
        {filterDefs.filter((def) => !def.more).map(select)}
        {filtered ? (
          <Link
            href={`${catalogPage}?view=email-library` as Route}
            className={buttonClasses('quiet')}
          >
            Clear all
          </Link>
        ) : null}
      </div>
      <details open={moreCount > 0} className="group">
        <summary className="type-caption w-fit cursor-pointer text-[var(--stone)]">
          {moreCount ? `More filters · ${moreCount} on` : 'More filters'}
        </summary>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {filterDefs.filter((def) => def.more).map(select)}
          <FilterPill
            name="quality"
            label="Design quality"
            all="Any design quality"
            value={filters.quality ? String(filters.quality) : ''}
            options={qualityOptions}
          />
        </div>
      </details>
    </FilterForm>
  )
  return (
    <section className="flex flex-col gap-[var(--space-8)]">
      <CatalogRefresh active={data.active} />
      {canUpload ? (
        <CatalogIntake figmaReady={figmaReady} toolbar={toolbar} />
      ) : (
        toolbar
      )}
      {counts ? <LibraryCounts counts={counts} filters={filters} /> : null}
      {!!data.imports.length && (
        <details className="type-caption -mt-[var(--space-4)]">
          <summary className="cursor-pointer text-[var(--stone)]">
            Recent Figma imports
          </summary>
          <ul className="mt-3 flex flex-col gap-2">
            {data.imports.map(({ row, job }) => {
              const link = frameLink(row)
              const result = job?.result
              const count =
                result &&
                typeof result === 'object' &&
                !Array.isArray(result) &&
                typeof result.frames === 'number'
                  ? result.frames
                  : null
              const note =
                reviewNote(job) ??
                (job?.last_error_code
                  ? explanations[job.last_error_code]
                  : null)
              return (
                <li key={row.id} className="flex flex-wrap gap-x-3">
                  <span>
                    {count === null
                      ? row.kind === 'figma_batch'
                        ? `Export batch · ${jobStatus(job)}`
                        : jobStatus(job)
                      : `${count} frames scheduled for export`}
                  </span>
                  {note ? (
                    <span className="text-[var(--stone)]">{note}</span>
                  ) : null}
                  {link && (
                    <a
                      href={link}
                      target="_blank"
                      rel="noreferrer"
                      className="underline"
                    >
                      Figma source
                    </a>
                  )}
                  {canUpload &&
                    (job?.status === 'failed' || reviewNote(job)) && (
                      <CatalogRetry id={row.id} />
                    )}
                </li>
              )
            })}
          </ul>
        </details>
      )}
      {data.entries.length === 0 ? (
        <p className="type-body py-[var(--space-12)] text-center text-[var(--stone)]">
          {data.total || filtered
            ? 'No emails match these filters'
            : 'No emails yet. Add files or a Figma link to start'}
        </p>
      ) : null}
      <LibraryGrid
        canDelete={canUpload}
        cards={data.entries.map((entry) => card(entry, canUpload))}
      />
      {pages > 1 && (
        <nav
          aria-label="Email library pages"
          className="flex items-center justify-center gap-3"
        >
          {filters.page > 1 ? (
            <Link
              href={linkTo(filters, filters.page - 1)}
              className={buttonClasses('outline', 'row')}
            >
              Previous
            </Link>
          ) : null}
          <span className="type-caption px-2 text-[var(--stone)] tabular-nums">
            {filters.page} of {pages}
          </span>
          {filters.page < pages ? (
            <Link
              href={linkTo(filters, filters.page + 1)}
              className={buttonClasses('outline', 'row')}
            >
              Next
            </Link>
          ) : null}
        </nav>
      )}
    </section>
  )
}
