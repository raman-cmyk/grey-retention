import type { Route } from 'next'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { BlockPreview } from '@/features/email/block-library/block-preview'
import { Search } from 'lucide-react'
import { CrawlControls } from '@/features/email/block-library/crawl-controls'
import { moveBlockCategory } from './block-category-action'
import { TextAreaField } from '@/features/admin/fields'
import { blockCatalog } from '@/features/email/blocks/catalog'
import {
  blockKinds,
  type BlockKind
} from '@/features/email/design-engine/blocks'
import { retireBlock } from './actions'
import type { AdminBlock, BlockLibraryView, BlockState } from './blocks-read'
import { ClosedForm, NotOpened, day } from './ui'

/**
 * ADM-TEMPLATES (owner pick 12): the shared email block library. Every
 * layout GROS builds Scratch emails from, drawn in a made-up sample brand,
 * with how often it is used. A super admin retires a block for every
 * store (with a reason), brings it back, or fixes its labels when the
 * tagger named it wrong. New blocks come in from the Competitor inbox.
 */

export const kindName: Record<BlockKind, string> = {
  header: 'Header',
  hero: 'Hero',
  text: 'Text',
  image: 'Picture',
  button: 'Button',
  product_grid: 'Product grid',
  columns: 'Columns',
  offer: 'Offer',
  social: 'Social links',
  footer: 'Footer',
  mixed: 'Mixed'
}
const familyName = new Map(blockCatalog.map((b) => [b.type, b.name]))
const stateName: Record<BlockState, string> = {
  in_use: 'In use',
  retired: 'Retired',
  failed: 'Failed'
}
const n = (v: number) => new Intl.NumberFormat('en-GB').format(v)
const words = (s: string) => s.replaceAll('_', ' ')

export type BlockFilter = {
  kind: BlockKind | null
  state: BlockState
  page: number
  category?: string | null
  search?: string
}

export function blocksHref(f: Partial<BlockFilter>): Route {
  const q = new URLSearchParams()
  if (f.state && f.state !== 'in_use') q.set('state', f.state)
  if (f.kind) q.set('kind', f.kind)
  if (f.category) q.set('category', f.category)
  if (f.search) q.set('q', f.search)
  if (f.page && f.page > 1) q.set('page', String(f.page))
  const s = q.toString()
  return (s ? `/admin/templates?${s}` : '/admin/templates') as Route
}

export function BlocksScreen({
  library,
  filter
}: {
  library: BlockLibraryView | null
  filter: BlockFilter
}) {
  if (!library)
    return <NotOpened what="The block library" href={blocksHref(filter)} />
  const pages = Math.max(1, Math.ceil(library.total / library.perPage))
  const c = library.counts
  return (
    <ActionAnswers>
      <div className="flex flex-col gap-[var(--space-6)]">
        <div className="flex flex-wrap items-center justify-between gap-5">
          <nav aria-label="Block state" className="flex items-center gap-5">
            {(['in_use', 'retired', 'failed'] as const).map((state) => (
              <a
                key={state}
                href={blocksHref({ ...filter, state, page: 1 })}
                aria-current={state === filter.state ? 'page' : undefined}
                className={`py-2 text-sm ${state === filter.state ? 'font-semibold text-[var(--forest)]' : 'text-[var(--stone)]'}`}
              >
                {stateName[state]}{' '}
                <span className="ml-1 tabular-nums">
                  {n(
                    state === 'in_use'
                      ? c.inUse
                      : state === 'retired'
                        ? c.retired
                        : c.failed
                  )}
                </span>
              </a>
            ))}
          </nav>
          <CrawlControls canChange={library.super} />
        </div>
        <form
          action="/admin/templates"
          method="get"
          aria-label="Filter blocks"
          className="flex flex-wrap items-center gap-3"
        >
          {filter.state !== 'in_use' ? (
            <input type="hidden" name="state" value={filter.state} />
          ) : null}
          <div className="flex h-11 min-w-56 flex-1 items-center gap-2 rounded-lg border border-[var(--line)] bg-white px-3">
            <Search
              size={16}
              aria-hidden="true"
              className="text-[var(--stone)]"
            />
            <input
              name="q"
              aria-label="Search blocks"
              placeholder="Search blocks"
              maxLength={100}
              defaultValue={filter.search ?? ''}
              className="min-w-0 flex-1 bg-transparent text-sm outline-none"
            />
          </div>
          <select
            name="kind"
            aria-label="Block kind"
            defaultValue={filter.kind ?? ''}
            className="h-11 rounded-lg border border-[var(--line)] bg-white px-3 text-sm"
          >
            <option value="">All groups</option>
            {blockKinds.map((kind) => (
              <option key={kind} value={kind}>
                {kindName[kind]}
              </option>
            ))}
          </select>
          <select
            name="category"
            aria-label="Section category"
            defaultValue={filter.category ?? ''}
            className="h-11 max-w-80 rounded-lg border border-[var(--line)] bg-white px-3 text-sm"
          >
            <option value="">All sections</option>
            {blockKinds
              .filter((k) =>
                (library.categories ?? []).some((c) => c.kind === k)
              )
              .map((kind) => (
                <optgroup key={kind} label={kindName[kind]}>
                  {(library.categories ?? [])
                    .filter((c) => c.kind === kind)
                    .map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.name} ({n(c.count)})
                      </option>
                    ))}
                </optgroup>
              ))}
          </select>
          <button
            type="submit"
            className="h-11 rounded-lg border border-[var(--line)] px-4 text-sm font-medium"
          >
            Apply
          </button>
        </form>
        <div className="flex flex-col gap-6">
          {library.blocks.length === 0 ? (
            <p className="type-body text-[var(--stone)]">
              {filter.state === 'retired'
                ? 'No retired blocks.'
                : filter.state === 'failed'
                  ? 'No block failed its check.'
                  : filter.search || filter.category || filter.kind
                    ? 'No matching blocks.'
                    : 'Crawl emails to collect reusable sections.'}
            </p>
          ) : (
            <ul
              aria-label="Block list"
              className="grid grid-cols-1 gap-[var(--space-6)] md:grid-cols-2 xl:grid-cols-3"
            >
              {library.blocks.map((b) => (
                <BlockCard
                  key={b.id}
                  block={b}
                  canChange={library.super}
                  categories={library.categories ?? []}
                />
              ))}
            </ul>
          )}
          {pages > 1 ? (
            <div className="flex flex-wrap items-center gap-[var(--space-4)]">
              {filter.page > 1 ? (
                <ButtonLink
                  href={blocksHref({ ...filter, page: filter.page - 1 })}
                  label="Previous"
                  kind="outline"
                  size="row"
                />
              ) : null}
              <p className="type-body text-[var(--stone)]">
                Page {filter.page} of {pages}
              </p>
              {filter.page < pages ? (
                <ButtonLink
                  href={blocksHref({ ...filter, page: filter.page + 1 })}
                  label="Next"
                  kind="outline"
                  size="row"
                />
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </ActionAnswers>
  )
}

function BlockCard({
  block: b,
  canChange,
  categories
}: {
  block: AdminBlock
  canChange: boolean
  categories: NonNullable<BlockLibraryView['categories']>
}) {
  const name =
    b.categoryName ??
    `${kindName[b.kind]}${b.family ? `: ${familyName.get(b.family as never) ?? words(b.family)}` : ''}`
  const used = `Used ${n(b.uses)} ${b.uses === 1 ? 'time' : 'times'}${b.brands > 1 ? ` by ${n(b.brands)} brands` : ''}`
  return (
    <li
      aria-label={`${name}, ${used.toLowerCase()}`}
      className="flex flex-col gap-[var(--space-3)] rounded-[var(--radius-md)] bg-[var(--mist)] p-[var(--space-4)]"
    >
      {b.html ? (
        <BlockPreview name={name} html={b.html} example={b.exampleHtml} />
      ) : (
        <div className="type-caption flex h-[16rem] items-center justify-center rounded-[var(--radius-md)] bg-[var(--white)] text-[var(--stone)]">
          This block cannot be drawn.
        </div>
      )}
      <div className="flex flex-col gap-[var(--space-1)]">
        <p className="type-body-strong">{name}</p>
        <p className="type-caption text-[var(--stone)]">{used}</p>
        {b.emailTypes.length ? (
          <p className="type-caption text-[var(--stone)]">
            In {b.emailTypes.slice(0, 4).map(words).join(', ')} emails
          </p>
        ) : null}
        {b.failure ? (
          <p className="type-caption text-[var(--stone)]">
            Failed: {words(b.failure)}. GROS never uses it.
          </p>
        ) : null}
        {b.retiredReason ? (
          <p className="type-caption text-[var(--stone)]">
            Retired {day(b.retiredAt)}
            {b.retiredBy ? ` by ${b.retiredBy}` : ''}: {b.retiredReason}
          </p>
        ) : null}
      </div>
      {canChange && !b.failure ? (
        <div className="flex flex-col gap-[var(--space-3)]">
          {b.retiredReason !== null ? (
            <ActionButton
              action={retireBlock}
              kind="outline"
              size="row"
              label="Use it again"
              spokenLabel={`Use it again: ${name}`}
              fields={{ block: b.id, retire: 'no', shown: b.updatedAt }}
            />
          ) : (
            <ClosedForm label="Retire for every store">
              <ActionButton
                action={retireBlock}
                kind="outline"
                size="row"
                label="Retire this block"
                spokenLabel={`Retire this block: ${name}`}
                fields={{ block: b.id, retire: 'yes', shown: b.updatedAt }}
              >
                <TextAreaField
                  label="Why (the admin log keeps it)"
                  name="reason"
                  rows={2}
                  minLength={3}
                  maxLength={300}
                />
              </ActionButton>
            </ClosedForm>
          )}
          <ClosedForm label="Move category">
            <ActionButton
              action={moveBlockCategory}
              kind="outline"
              size="row"
              label="Save category"
              spokenLabel={`Save category: ${name}`}
              fields={{ block: b.id, shown: b.updatedAt }}
            >
              <label className="flex flex-col gap-2 text-sm">
                Category
                <input
                  name="category"
                  required
                  maxLength={100}
                  defaultValue={b.categoryName ?? ''}
                  list={`categories-${b.id}`}
                  className="h-10 rounded-lg border border-[var(--line)] bg-white px-3"
                />
              </label>
              <datalist id={`categories-${b.id}`}>
                {categories
                  .filter((c) => c.kind === b.kind)
                  .map((c) => (
                    <option key={c.key} value={c.name} />
                  ))}
              </datalist>
            </ActionButton>
          </ClosedForm>
        </div>
      ) : null}
    </li>
  )
}
