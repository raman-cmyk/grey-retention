import type { Route } from 'next'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Card, Tile } from '@/components/gros/card'
import { SelectField, TextAreaField } from '@/features/admin/fields'
import { blockCatalog } from '@/features/email/blocks/catalog'
import {
  blockKinds,
  type BlockKind
} from '@/features/email/design-engine/blocks'
import { fixBlock, retireBlock } from './actions'
import type { AdminBlock, BlockLibraryView, BlockState } from './blocks-read'
import { AdminTable, ClosedForm, NotOpened, day } from './ui'

/**
 * ADM-TEMPLATES (owner pick 12): the shared email block library. Every
 * layout GROS builds Scratch emails from, drawn in a made-up sample brand,
 * with how often it is used. A super admin retires a block for every
 * store (with a reason), brings it back, or fixes its labels when the
 * tagger named it wrong. New blocks come in from the Inspiration inbox.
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
  failed: 'Failed the check'
}
const n = (v: number) => new Intl.NumberFormat('en-GB').format(v)
const words = (s: string) => s.replaceAll('_', ' ')

export type BlockFilter = {
  kind: BlockKind | null
  state: BlockState
  page: number
}

export function blocksHref(f: Partial<BlockFilter>): Route {
  const q = new URLSearchParams()
  if (f.state && f.state !== 'in_use') q.set('state', f.state)
  if (f.kind) q.set('kind', f.kind)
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
        <Card label="Email block library">
          <div className="flex flex-col gap-[var(--space-6)]">
            <div className="flex flex-wrap items-start justify-between gap-[var(--space-4)]">
              <div className="flex max-w-[720px] flex-col gap-[var(--space-1)]">
                <h2 className="type-heading">Email block library</h2>
                <p className="type-body text-[var(--stone)]">
                  The layouts GROS builds emails from. New ones come in from the
                  emails in the Inspiration inbox. Each is drawn here in a
                  made-up sample brand; stores see it in their own look.
                </p>
              </div>
              <ButtonLink
                href="/admin/inbox"
                label="Open the Inspiration inbox"
                kind="outline"
                size="row"
              />
            </div>
            <div className="grid grid-cols-2 gap-[var(--space-3)] lg:grid-cols-4">
              <Tile label="In use" value={n(c.inUse)} />
              <Tile label="Retired by GROS" value={n(c.retired)} />
              <Tile label="Failed the quality check" value={n(c.failed)} />
              <Tile label="Stores’ own (private)" value={n(c.private)} />
            </div>
          </div>
        </Card>

        <Card label="Blocks">
          <div className="flex flex-col gap-[var(--space-6)]">
            <nav
              aria-label="Block state"
              className="flex flex-wrap gap-[var(--space-2)]"
            >
              {(['in_use', 'retired', 'failed'] as const).map((s) => (
                <ButtonLink
                  key={s}
                  href={blocksHref({ state: s })}
                  label={`${stateName[s]} (${n(s === 'in_use' ? c.inUse : s === 'retired' ? c.retired : c.failed)})`}
                  kind={s === filter.state ? 'main' : 'outline'}
                  size="row"
                />
              ))}
            </nav>
            <nav
              aria-label="Block kind"
              className="flex flex-wrap gap-[var(--space-2)]"
            >
              <ButtonLink
                href={blocksHref({ state: filter.state })}
                label="Every kind"
                kind={filter.kind === null ? 'main' : 'outline'}
                size="row"
              />
              {blockKinds
                .filter((k) => library.kinds[k] || k === filter.kind)
                .map((k) => (
                  <ButtonLink
                    key={k}
                    href={blocksHref({ state: filter.state, kind: k })}
                    label={`${kindName[k]} (${n(library.kinds[k] ?? 0)})`}
                    kind={k === filter.kind ? 'main' : 'outline'}
                    size="row"
                  />
                ))}
            </nav>
            {library.blocks.length === 0 ? (
              <p className="type-body text-[var(--stone)]">
                {filter.state === 'retired'
                  ? 'No retired blocks.'
                  : filter.state === 'failed'
                    ? 'No block failed its check.'
                    : 'No blocks here yet. They come in as the Inspiration inbox reads emails.'}
              </p>
            ) : (
              <ul
                aria-label="Block list"
                className="grid grid-cols-1 gap-[var(--space-6)] md:grid-cols-2 xl:grid-cols-3"
              >
                {library.blocks.map((b) => (
                  <BlockCard key={b.id} block={b} canChange={library.super} />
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
        </Card>

        <Card label="Section types">
          <div className="flex flex-col gap-[var(--space-6)]">
            <div className="flex flex-col gap-[var(--space-1)]">
              <h2 className="type-heading">The 20 section types</h2>
              <p className="type-body text-[var(--stone)]">
                Built into GROS. Each block in the library is labelled with one
                of them, and the writers fill them in.
              </p>
            </div>
            <AdminTable
              label="Section types"
              empty="None."
              columns={[
                { label: 'Section type', width: 'minmax(0,2fr)' },
                { label: 'What it is for', width: 'minmax(0,5fr)' }
              ]}
              rows={blockCatalog.map((t) => ({
                key: t.type,
                cells: [t.name, t.purpose]
              }))}
            />
          </div>
        </Card>
      </div>
    </ActionAnswers>
  )
}

function BlockCard({
  block: b,
  canChange
}: {
  block: AdminBlock
  canChange: boolean
}) {
  const name = `${kindName[b.kind]}${b.family ? `: ${familyName.get(b.family as never) ?? words(b.family)}` : ''}`
  const used = `Used ${n(b.uses)} ${b.uses === 1 ? 'time' : 'times'}${b.brands > 1 ? ` by ${n(b.brands)} brands` : ''}`
  const familyOptions = [
    ...(b.family ? [] : [{ value: '', label: 'Choose one', disabled: true }]),
    ...blockCatalog.map((t) => ({ value: t.type, label: t.name }))
  ]
  return (
    <li
      aria-label={`${name}, ${used.toLowerCase()}`}
      className="flex flex-col gap-[var(--space-3)] rounded-[var(--radius-md)] bg-[var(--mist)] p-[var(--space-4)]"
    >
      {b.html ? (
        <iframe
          title={`${name}, drawn in a sample brand`}
          sandbox=""
          referrerPolicy="no-referrer"
          srcDoc={b.html}
          className="h-[16rem] w-full rounded-[var(--radius-md)] bg-[var(--white)]"
        />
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
          <ClosedForm label="Change the section type">
            <ActionButton
              action={fixBlock}
              kind="outline"
              size="row"
              label="Save section type"
              spokenLabel={`Save section type: ${name}`}
              fields={{ block: b.id, shown: b.updatedAt }}
            >
              <SelectField
                label="Section type"
                name="family"
                defaultValue={b.family ?? ''}
                options={familyOptions}
              />
            </ActionButton>
          </ClosedForm>
        </div>
      ) : null}
    </li>
  )
}
