import type { Route } from 'next'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { Button } from '@/components/gros/button'
import { industries, industryName } from '@/features/intelligence/taxonomy'
import { CatalogIntake, CatalogRefresh, CatalogRetry } from './intake-form'
import {
  catalogAdminEndpoint,
  catalogEmailTypes,
  catalogPage,
  figmaLink,
  figmaTargetSchema,
  sequenceRoles
} from './contracts'
import { rowsPerPage, type readCatalog } from './data'

type Filters = {
  q: string
  niche: string | null
  type: string | null
  stage: string | null
  page: number
}
type Data = Awaited<ReturnType<typeof readCatalog>>
const words = (key: string) => key.replaceAll('_', ' ')
const inputClass =
  'min-h-11 rounded-md border border-[var(--line)] bg-[var(--white)] px-3 text-sm'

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
  const url = new URLSearchParams({ view: 'email-library' })
  if (filters.q) url.set('q', filters.q)
  if (filters.niche) url.set('niche', filters.niche)
  if (filters.type) url.set('type', filters.type)
  if (filters.stage) url.set('stage', filters.stage)
  if (page > 1) url.set('page', String(page))
  return `${catalogPage}?${url}` as Route
}

export function CatalogScreen({
  data,
  filters,
  canUpload,
  figmaReady
}: {
  data: Data
  filters: Filters
  canUpload: boolean
  figmaReady: boolean
}) {
  const pages = Math.max(1, Math.ceil(data.total / rowsPerPage))
  return (
    <section className="space-y-8">
      <CatalogRefresh active={data.active} />
      {canUpload && <CatalogIntake figmaReady={figmaReady} />}
      {!!data.imports.length && (
        <details>
          <summary className="cursor-pointer text-sm font-semibold">
            Recent Figma imports
          </summary>
          <ul className="mt-3 space-y-2 text-sm">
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
              return (
                <li key={row.id} className="flex flex-wrap gap-x-3">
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
                  <span>
                    {count === null
                      ? row.kind === 'figma_batch'
                        ? `Export batch · ${jobStatus(job)}`
                        : jobStatus(job)
                      : `${count} frames scheduled for export`}
                  </span>
                  <span className="text-[var(--stone)]">
                    {reviewNote(job) ??
                      (job?.last_error_code
                        ? explanations[job.last_error_code]
                        : null)}
                  </span>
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
      <form action={catalogPage} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="view" value="email-library" />
        <label className="flex min-w-52 flex-1 flex-col gap-1 text-sm font-medium">
          Search
          <input
            className={inputClass}
            type="search"
            name="q"
            defaultValue={filters.q}
            placeholder="What are you making? e.g. skincare product drop teaser"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Niche
          <select
            className={inputClass}
            name="niche"
            defaultValue={filters.niche ?? ''}
          >
            <option value="">All niches</option>
            {industries.map((industry) => (
              <option key={industry} value={industry}>
                {industryName(industry)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Email type
          <select
            className={inputClass}
            name="type"
            defaultValue={filters.type ?? ''}
          >
            <option value="">All email types</option>
            {catalogEmailTypes.map((type) => (
              <option key={type} value={type}>
                {words(type)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium">
          Stage
          <select
            className={inputClass}
            name="stage"
            defaultValue={filters.stage ?? ''}
          >
            <option value="">Any stage</option>
            {sequenceRoles.map((role) => (
              <option key={role} value={role}>
                {words(role)}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" kind="outline" label="Apply filters" />
      </form>
      {data.entries.length === 0 ? (
        <p className="text-sm text-[var(--stone)]">
          {data.total ||
          filters.q ||
          filters.niche ||
          filters.type ||
          filters.stage
            ? 'No emails match these filters.'
            : 'No emails yet. Upload files or import a Figma design to get started.'}
        </p>
      ) : (
        <>
          {data.ranked && (
            <p className="text-sm text-[var(--stone)]">
              Best matches first: niche, purpose, stage and moment, then the
              stronger designs.
            </p>
          )}
          <ul className="divide-y divide-[var(--line)] border-y border-[var(--line)]">
            {data.entries.map(({ row, job, match }) => {
              const labels = row.labels
              const source = `${catalogAdminEndpoint}&id=${row.id}`
              const figma = row.kind === 'figma_frame' ? frameLink(row) : null
              const note =
                reviewNote(job) ??
                (job?.last_error_code
                  ? explanations[job.last_error_code]
                  : null)
              return (
                <li key={row.id} className="py-4 text-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="max-w-full font-semibold break-words">
                      {row.title}
                    </h2>
                    <div className="flex flex-wrap gap-3 text-[var(--stone)]">
                      {row.preview_path && (
                        <a
                          href={`${source}&preview=1`}
                          className="underline"
                          target="_blank"
                          rel="noreferrer"
                        >
                          Preview
                        </a>
                      )}
                      {row.source_path && (
                        <a href={source} className="underline">
                          Download
                        </a>
                      )}
                      {figma && (
                        <a
                          href={figma}
                          className="underline"
                          target="_blank"
                          rel="noreferrer"
                        >
                          Open in Figma
                        </a>
                      )}
                    </div>
                  </div>
                  {labels ? (
                    <>
                      <p className="mt-1">
                        {[
                          labels.brand,
                          labels.niche || industryName(labels.industry),
                          words(labels.emailType),
                          labels.sequenceRole === 'unknown'
                            ? ''
                            : words(labels.sequenceRole),
                          labels.occasion,
                          `design ${labels.designQuality}/5`
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      {match && !!match.reasons.length && (
                        <p className="mt-1 text-[var(--stone)]">
                          Matches {match.reasons.join(', ')}
                        </p>
                      )}
                      {labels.headline && (
                        <p className="mt-2 font-medium">“{labels.headline}”</p>
                      )}
                      <p className="mt-2 text-[var(--stone)]">
                        {labels.summary}
                      </p>
                      {!!labels.useWhen.length && (
                        <p className="mt-2">
                          Use when {labels.useWhen.join('; ')}
                        </p>
                      )}
                      {!!labels.keywords.length && (
                        <p className="mt-2">{labels.keywords.join(' · ')}</p>
                      )}
                      <details className="mt-2 text-[var(--stone)]">
                        <summary className="cursor-pointer">
                          More labels
                        </summary>
                        <p className="mt-1">
                          Niche {labels.nicheTags.join(' › ') || labels.niche} ·
                          Products {labels.productTypes.join(', ') || 'none'} ·
                          Audience {labels.audience || 'unclear'} · Price{' '}
                          {words(labels.pricePoint)}
                        </p>
                        <p className="mt-1">
                          {words(labels.sendType)} · Angle {words(labels.angle)}{' '}
                          · Offer {labels.offer || words(labels.offerType)} ·
                          Urgency {words(labels.urgency)} · Season{' '}
                          {words(labels.season)} · Button{' '}
                          {labels.primaryCta || 'none'}
                        </p>
                        <p className="mt-1">
                          Hero {words(labels.heroType)} · Sections{' '}
                          {labels.sections.map(words).join(' → ') || 'unclear'}
                        </p>
                        <p className="mt-1">
                          Mechanics{' '}
                          {labels.mechanics.map(words).join(', ') || 'none'} ·
                          Style {labels.visualStyle.map(words).join(', ')} ·
                          Tone {labels.tone.join(', ')} · {words(labels.format)}{' '}
                          · {labels.copyLength} copy · Colours{' '}
                          {labels.palette.join(' ')}
                        </p>
                        {labels.qualityNote && (
                          <p className="mt-1">Quality: {labels.qualityNote}</p>
                        )}
                      </details>
                    </>
                  ) : (
                    <p className="mt-1 text-[var(--stone)]">
                      {note ?? jobStatus(job)}
                    </p>
                  )}
                  {canUpload &&
                    !labels &&
                    (job?.status === 'failed' || reviewNote(job)) && (
                      <div className="mt-2">
                        <CatalogRetry id={row.id} />
                      </div>
                    )}
                  {labels && note && (
                    <p className="mt-2 text-[var(--stone)]">{note}</p>
                  )}
                </li>
              )
            })}
          </ul>
        </>
      )}
      {pages > 1 && (
        <nav
          aria-label="Email library pages"
          className="flex items-center gap-4 text-sm"
        >
          {filters.page > 1 && (
            <Link
              href={linkTo(filters, filters.page - 1)}
              className="underline"
            >
              Previous
            </Link>
          )}
          <span>
            Page {filters.page} of {pages}
          </span>
          {filters.page < pages && (
            <Link
              href={linkTo(filters, filters.page + 1)}
              className="underline"
            >
              Next
            </Link>
          )}
        </nav>
      )}
    </section>
  )
}
