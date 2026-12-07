import { Check, Circle, CircleDashed, Clock } from 'lucide-react'
import type { ReactNode } from 'react'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { ListRow, RowList } from '@/components/gros/list-row'
import {
  coverage,
  type CoverageInput,
  type CoverageItem,
  type CoverageState
} from './coverage'

/**
 * BDI-001: the Brand data checklist on the Brand page. Everything the
 * assistant needs to write this brand's emails, grouped, each row saying
 * what was found and where, or what is missing. Only GROS's own
 * components: a row's small picture shows its state with a line icon, and
 * its details say it in words (never an icon or colour alone). The owner
 * sees the one place to fill a missing item; staff read the same list
 * without buttons.
 */

const stateWords: Record<CoverageState, string> = {
  found: 'Found',
  partial: 'Partly found',
  missing: 'Missing',
  later: 'Not collected yet'
}

const icons: Record<CoverageState, ReactNode> = {
  found: <Check size={18} />,
  partial: <CircleDashed size={18} />,
  missing: <Circle size={18} />,
  later: <Clock size={18} />
}

function StateThumb({ state }: { state: CoverageState }) {
  return (
    <span
      aria-hidden
      className="gros-thumb flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--mist)] text-[var(--stone)]"
    >
      {icons[state]}
    </span>
  )
}

function Row({ item, owner }: { item: CoverageItem; owner: boolean }) {
  return (
    <ListRow
      wrap
      thumbnail={<StateThumb state={item.state} />}
      title={item.label}
      details={[stateWords[item.state], item.detail]}
      end={
        owner && item.fix ? (
          <ButtonLink
            href={item.fix.href}
            label={item.fix.label}
            kind="outline"
            size="row"
          />
        ) : null
      }
    />
  )
}

export function BrandDataCard({
  input,
  owner,
  assistant
}: {
  input: CoverageInput | null
  owner: boolean
  assistant: string
}) {
  const title = 'Brand data'
  const list = input ? coverage(input, assistant) : null
  const all = list ? list.groups.flatMap((g) => g.items) : []
  // What the owner can fill in today comes first; the whole list is one
  // click away, so the page is not forty rows long before his own cards.
  const todo = all.filter((i) => i.fix && i.state !== 'found')
  return (
    <Card label={title}>
      <div className="flex flex-col gap-[var(--space-5)]">
        <div className="flex flex-col gap-[var(--space-2)]">
          <h2
            id="brand-data"
            className="type-heading scroll-mt-[var(--space-6)]"
          >
            {title}
          </h2>
          <p className="type-body text-[var(--stone)]">
            {list
              ? `${assistant} has ${list.found} of the ${list.total} things it can collect today to write your emails.`
              : 'We could not read your brand data just now. Your brand details are safe.'}
          </p>
        </div>
        {list ? (
          <>
            {owner && todo.length ? (
              <section className="flex flex-col gap-[var(--space-3)]">
                <h3 className="type-body-strong">What you can add now</h3>
                <RowList label="What you can add now">
                  {todo.map((item) => (
                    <Row key={item.key} item={item} owner={owner} />
                  ))}
                </RowList>
              </section>
            ) : null}
            <details className="group">
              <summary className="type-body-strong cursor-pointer rounded-[var(--radius-sm)] text-[var(--forest)] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-[var(--forest)]">
                {`See the whole list (${all.length} things)`}
              </summary>
              <div className="mt-[var(--space-5)] grid gap-x-[var(--space-8)] gap-y-[var(--space-6)] lg:grid-cols-2">
                {list.groups.map((group) => (
                  <section
                    key={group.key}
                    className="flex flex-col gap-[var(--space-3)]"
                  >
                    <h3 className="type-body-strong">{group.label}</h3>
                    <RowList label={group.label}>
                      {group.items.map((item) => (
                        <Row key={item.key} item={item} owner={owner} />
                      ))}
                    </RowList>
                  </section>
                ))}
              </div>
            </details>
          </>
        ) : (
          <div>
            <ButtonLink href="/brand" label="Try again" kind="outline" />
          </div>
        )}
      </div>
    </Card>
  )
}
