import type { Route } from 'next'
import { ButtonLink } from '@/components/gros/button'
import { ErrorState } from '@/components/gros/states'
import { NavigationLink } from '@/components/gros/navigation-link'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * ADM-CONSOLE: the admin screens' shared parts. A table on one grid (every
 * column lines up, owner rule of 7 Dec 2026), a closed form ("nothing to
 * fill in may be openly visible": it opens on its button) and dates in
 * words.
 */
export type Column = { label: string; width?: string }

export function AdminTable({
  label,
  columns,
  rows,
  empty
}: {
  label: string
  columns: readonly Column[]
  rows: readonly { key: string; cells: readonly ReactNode[] }[]
  empty: string
}) {
  if (!rows.length)
    return <p className="type-body text-[var(--stone)]">{empty}</p>
  const template = columns.map((c) => c.width ?? 'minmax(0,1fr)').join(' ')
  return (
    <div
      role="table"
      aria-label={label}
      className="flex flex-col overflow-x-auto"
    >
      <div
        role="row"
        className="grid min-w-[720px] gap-[var(--space-4)] px-[var(--space-4)] pb-[var(--space-2)]"
        style={{ gridTemplateColumns: template }}
      >
        {columns.map((c) => (
          <span
            key={c.label}
            role="columnheader"
            className="type-caption text-[var(--stone)]"
          >
            {c.label}
          </span>
        ))}
      </div>
      {rows.map((row) => (
        <div
          key={row.key}
          role="row"
          className="grid min-w-[720px] items-center gap-[var(--space-4)] rounded-[var(--radius-md)] px-[var(--space-4)] py-[var(--space-3)] odd:bg-[var(--mist)]"
          style={{ gridTemplateColumns: template }}
        >
          {row.cells.map((cell, i) => (
            <div
              key={columns[i]?.label ?? i}
              role="cell"
              className="type-body min-w-0 break-words"
            >
              {cell}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

/** Links that choose what a list shows; the one in use is filled. */
export function FilterLinks({
  label,
  items
}: {
  label: string
  items: readonly { label: string; href: string; here: boolean }[]
}) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-[var(--space-2)]">
      {items.map((item) => (
        <NavigationLink
          key={item.href}
          href={item.href as Route}
          aria-current={item.here ? 'true' : undefined}
          className={cn(
            'type-label inline-flex h-9 items-center rounded-[var(--radius-pill)] px-[var(--space-4)]',
            item.here
              ? 'bg-[var(--forest)] text-[var(--white)]'
              : 'bg-[var(--mist)] text-[var(--ink)] hover:bg-[var(--lime-soft)]'
          )}
        >
          {item.label}
        </NavigationLink>
      ))}
    </nav>
  )
}

/** One line: a search box and its button. `kept` rides along unseen. */
export function SearchRow({
  action,
  label,
  value,
  placeholder,
  kept = {}
}: {
  action: string
  label: string
  value: string
  placeholder?: string
  kept?: Record<string, string>
}) {
  return (
    <form
      action={action}
      role="search"
      aria-label={label}
      className="flex min-w-0 flex-1 gap-[var(--space-3)]"
    >
      {Object.entries(kept).map(([name, v]) =>
        v ? <input key={name} type="hidden" name={name} value={v} /> : null
      )}
      <input
        type="search"
        name="q"
        aria-label={label}
        defaultValue={value}
        placeholder={placeholder}
        maxLength={120}
        className={cn(selectClass, 'max-w-[560px] min-w-0 flex-1')}
      />
      <button
        type="submit"
        className="type-body-strong h-[var(--control-sm)] shrink-0 cursor-pointer rounded-[var(--radius-pill)] border-2 border-[var(--forest)] px-[var(--space-6)] text-[var(--forest)]"
      >
        Search
      </button>
    </form>
  )
}

/** A list to choose from, drawn as the GROS input. */
export const selectClass =
  'type-body h-[var(--control-sm)] w-full rounded-[var(--radius-md)] border-2 border-transparent bg-[var(--mist)] px-[var(--space-4)] text-[var(--ink)] focus:border-[var(--forest)] focus:bg-[var(--white)] focus:outline-none'

/** Two lines in one cell: the main words and a quieter line under them. */
export function Two({ main, sub }: { main: ReactNode; sub?: ReactNode }) {
  return (
    <span className="flex flex-col">
      <span className="type-body-strong break-words">{main}</span>
      {sub ? (
        <span className="type-caption break-words text-[var(--stone)]">
          {sub}
        </span>
      ) : null}
    </span>
  )
}

/** A form kept closed until its button is pressed. */
export function ClosedForm({
  label,
  children,
  kind = 'outline',
  wide = false
}: {
  label: string
  children: ReactNode
  kind?: 'outline' | 'main'
  /** Long instruction editors and model tables use the available panel width. */
  wide?: boolean
}) {
  return (
    <details className="group flex flex-col">
      <summary
        className={cn(
          'type-body-strong inline-flex h-[var(--control-sm)] w-fit cursor-pointer list-none items-center rounded-[var(--radius-pill)] px-[var(--space-6)] [&::-webkit-details-marker]:hidden',
          kind === 'main'
            ? 'bg-[var(--forest)] text-[var(--white)]'
            : 'border-2 border-[var(--forest)] text-[var(--forest)]'
        )}
      >
        <span className="group-open:hidden">{label}</span>
        <span className="hidden group-open:inline">Close</span>
      </summary>
      <div
        className={cn(
          'flex flex-col gap-[var(--space-4)] pt-[var(--space-5)]',
          !wide && 'max-w-[560px]'
        )}
      >
        {children}
      </div>
    </details>
  )
}

/** "7 Dec 2026" (UTC), or the given word when there is no date. */
export function day(iso: string | null | undefined, none = 'Never') {
  if (!iso) return none
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return none
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC'
  })
}

/** "7 Dec 2026, 20:51 UTC". */
export function moment(iso: string) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return `${d.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC'
  })} UTC`
}

/** A page whose read failed: what did not open, and Try again. */
export function NotOpened({ what, href }: { what: string; href: Route }) {
  return (
    <ErrorState
      title={`${what} did not open`}
      reason="The read failed. Reload the page to try again."
      action={<ButtonLink href={href} label="Try again" />}
    />
  )
}
