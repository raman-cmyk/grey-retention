import type { Route } from 'next'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { industries, industryName } from '@/features/intelligence/taxonomy'
import { cn } from '@/lib/utils'
import { catalogPage, originNames } from './contracts'
import type { CatalogCounts } from './data'
import { filterParams, type CatalogFilters } from './filters'

const number = (value: number) => value.toLocaleString('en-US')
const plural = (value: number, word: string) =>
  `${number(value)} ${word}${value === 1 ? '' : 's'}`
const typeName = (key: string) => {
  const words = key.replaceAll('_', ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}
const nicheName = (key: string) =>
  industryName(industries.find((value) => value === key) ?? 'other')

function List({
  title,
  counts,
  name,
  chosen,
  link,
  className
}: {
  title: string
  counts: Record<string, number>
  name: (key: string) => string
  chosen: string | null
  link: (key: string | null) => Route
  className: string
}) {
  // Biggest first; emails still waiting for labels always come last.
  const rows = Object.entries(counts).sort(
    ([a, x], [b, y]) =>
      Number(a === 'unlabelled') - Number(b === 'unlabelled') ||
      y - x ||
      a.localeCompare(b)
  )
  const row = 'flex items-baseline justify-between gap-3 px-3 py-1 text-[15px]'
  return (
    <section aria-label={title} className="min-w-0">
      <h3 className="type-body-strong px-3 pb-1">{title}</h3>
      <ul className={className}>
        {rows.map(([key, count]) => (
          <li key={key} className="break-inside-avoid">
            {key === 'unlabelled' ? (
              <span className={cn(row, 'text-[var(--stone)]')}>
                Waiting for labels
                <span className="tabular-nums">{number(count)}</span>
              </span>
            ) : (
              <Link
                href={link(chosen === key ? null : key)}
                aria-current={chosen === key ? 'true' : undefined}
                className={cn(
                  row,
                  'rounded-[var(--radius-pill)]',
                  chosen === key
                    ? 'bg-[var(--lime)] text-[var(--forest)]'
                    : 'hover:bg-[var(--mist)]'
                )}
              >
                <span className="truncate">{name(key)}</span>
                <span className="tabular-nums">{number(count)}</span>
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * ADM-EMAIL-CATALOG-010: how many emails the library holds, and how many per
 * source, niche and type. The numbers follow the filters that are on; a row
 * turns its filter on, and off again when it is already chosen.
 */
export function LibraryCounts({
  counts,
  filters
}: {
  counts: CatalogCounts
  filters: CatalogFilters
}) {
  const href = (next: CatalogFilters) =>
    `${catalogPage}?${filterParams(next)}` as Route
  const pick = (key: 'niche' | 'type') => (value: string | null) => {
    const picks = { ...filters.picks }
    if (value) picks[key] = value
    else delete picks[key]
    return href({ ...filters, picks })
  }
  return (
    <details
      open
      className="rounded-[var(--radius-lg)] bg-[var(--white)] p-[var(--space-5)]"
    >
      <summary className="cursor-pointer px-3">
        <span className="type-body-strong tabular-nums">
          {plural(counts.total, 'email')}
        </span>{' '}
        <span className="text-[15px] text-[var(--stone)] tabular-nums">
          from {plural(counts.brands, 'brand')}
        </span>
      </summary>
      <div className="mt-4 flex flex-col gap-[var(--space-5)]">
        <List
          title="Source"
          counts={counts.origins}
          name={(key) => originNames[key] ?? key}
          chosen={filters.origin}
          link={(origin) => href({ ...filters, origin })}
          className="flex flex-wrap gap-x-2"
        />
        <div className="grid gap-[var(--space-5)] lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <List
            title="Niche"
            counts={counts.niches}
            name={nicheName}
            chosen={filters.picks.niche ?? null}
            link={pick('niche')}
            className="columns-2 gap-2"
          />
          <List
            title="Type"
            counts={counts.types}
            name={typeName}
            chosen={filters.picks.type ?? null}
            link={pick('type')}
            className="columns-2 gap-2 xl:columns-3"
          />
        </div>
      </div>
    </details>
  )
}
