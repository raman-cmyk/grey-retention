import type { Route } from 'next'
import type { CSSProperties } from 'react'
import { ButtonLink } from '@/components/gros/button'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { recipes, sendsWhen } from '@/features/journey/recipes'
import { templateGroups } from '@/features/journey/template-groups'
import {
  originalCards,
  shownMessage,
  type LibraryTemplate
} from '@/features/journey/template-library'
import { TemplateStrip } from '@/features/journey/template-strip'
import { MoveTemplate } from './flow-template-move'

const href = (path: string) => `/admin/flow-templates${path}` as Route
const gridClass =
  'grid grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-[var(--space-6)]'

/**
 * FLOW-TEMPLATES-001 (owner request, 30 Dec 2026): the library of Add new
 * flow as every store sees it, by its menu, each opening its editor.
 */
export function FlowTemplatesScreen({
  library,
  isSuper
}: {
  library: LibraryTemplate[]
  isSuper: boolean
}) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-[var(--space-4)]">
        <p className="type-body text-[var(--stone)]">
          A change shows in every store. Flows that are already built stay as
          they are.
        </p>
        {isSuper ? (
          <ButtonLink href={href('/new')} label="New template" />
        ) : null}
      </div>
      {templateGroups.map(([group, name]) => {
        const here = library.filter((t) => t.card.group === group)
        return (
          <section
            key={group}
            aria-label={name}
            className="flex flex-col gap-[var(--space-4)]"
          >
            <h2 className="type-heading">{name}</h2>
            {here.length ? (
              <ul className={gridClass}>
                {here.map((t, i) => (
                  <li
                    key={t.key}
                    className="flex flex-col gap-[var(--space-2)]"
                  >
                    <Link
                      href={href(`/${t.key}`)}
                      aria-label={`${isSuper ? 'Edit' : 'Open'} ${t.card.name}`}
                      className="flex flex-col gap-[var(--space-3)] rounded-[var(--radius-md)]"
                    >
                      <span
                        className={t.card.hidden ? 'opacity-50' : undefined}
                      >
                        <Strip template={t} />
                      </span>
                      <span className="px-1">
                        <span className="type-body-strong block">
                          {t.card.name}
                        </span>
                        <span className="type-caption block text-[var(--stone)]">
                          {[
                            recipes[t.card.kind].name,
                            t.own ? 'Yours' : t.changed ? 'Changed' : null,
                            t.card.hidden ? 'Hidden from stores' : null
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                    </Link>
                    {isSuper && here.length > 1 ? (
                      <MoveTemplate
                        id={t.key}
                        name={t.card.name}
                        first={i === 0}
                        last={i === here.length - 1}
                      />
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="type-body text-[var(--stone)]">No templates here</p>
            )}
          </section>
        )
      })}
    </>
  )
}

function Strip({
  template: { card }
}: {
  template: Pick<LibraryTemplate, 'card'>
}) {
  return (
    <span
      className="block"
      style={{ '--strip': 'var(--white)' } as CSSProperties}
    >
      <TemplateStrip
        messages={card.messages.map((m) => shownMessage(card.kind, m))}
      />
    </span>
  )
}

/** What starts a new template: every flow GROS can build. */
export function NewFlowTemplate() {
  const starts = [...originalCards.values()].filter(
    (card, i, all) => all.findIndex((c) => c.kind === card.kind) === i
  )
  return (
    <section
      aria-label="What starts the flow"
      className="flex flex-col gap-[var(--space-6)]"
    >
      <h2 className="type-heading">What starts the flow?</h2>
      {templateGroups.map(([group, name]) => (
        <div key={group} className="flex flex-col gap-[var(--space-3)]">
          <h3 className="type-body-strong">{name}</h3>
          <ul className={gridClass}>
            {starts
              .filter((card) => card.group === group)
              .map((card) => (
                <li key={card.kind}>
                  <Link
                    href={href(`/new?start=${card.kind}`)}
                    className="flex h-full min-h-[44px] flex-col gap-[var(--space-1)] rounded-[var(--radius-md)] bg-[var(--white)] p-[var(--space-5)]"
                  >
                    <span className="type-body-strong">
                      {recipes[card.kind].name}
                    </span>
                    <span className="type-caption text-[var(--stone)]">
                      When {sendsWhen(card.kind)}
                    </span>
                  </Link>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </section>
  )
}
