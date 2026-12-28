import type { Route } from 'next'
import { ActionButton } from '@/components/gros/action'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { playbookCategories } from '@/features/campaign-workspace/playbooks'
import { SequenceCardFace } from '@/features/campaign-workspace/sequence-card'
import {
  sampleBrand,
  sequenceShelf,
  type SequenceCard
} from '@/features/campaign-workspace/sequence-cards'
import { setFirstSequenceCards } from './sequence-card-actions'
import { ClosedForm, selectClass } from './ui'

/**
 * SEQ-CARDS (owner request, 28 Dec 2026): every campaign sequence card, as
 * stores see it, each opening its editor, and the four that stand first.
 */
export function SequenceCardsScreen({
  cards,
  first,
  isSuper
}: {
  cards: SequenceCard[]
  first: string[]
  isSuper: boolean
}) {
  const shown = sequenceShelf(cards, first)
  const names = shown.first.map((c) => c.name).join(', ')
  return (
    <>
      <section className="flex flex-col gap-[var(--space-4)]">
        <h2 className="type-heading">Sequence cards</h2>
        <p className="type-body text-[var(--stone)]">
          What stores see under Launch a sequence. In a store the small emails
          use its own photos, color and name. First on Campaigns: {names}.
        </p>
        {isSuper ? (
          <ClosedForm label="Change the first four">
            <ActionButton
              action={setFirstSequenceCards}
              label="Save the first four"
            >
              {shown.first.map((card, i) => (
                <label
                  key={`${i}-${card.id}`}
                  className="flex flex-col gap-[var(--space-2)]"
                >
                  <span className="gros-field-label">Place {i + 1}</span>
                  <select
                    name="first"
                    defaultValue={card.id}
                    className={selectClass}
                  >
                    {shown.cards.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </ActionButton>
          </ClosedForm>
        ) : null}
      </section>
      {playbookCategories.map((category) => (
        <section
          key={category.id}
          aria-label={category.name}
          className="flex flex-col gap-[var(--space-4)]"
        >
          <h3 className="type-heading">{category.name}</h3>
          <ul className="sequence-cards">
            {cards
              .filter((c) => c.category === category.id)
              .map((card, index) => (
                <li
                  key={card.id}
                  className="flex flex-col gap-[var(--space-2)]"
                >
                  <Link
                    href={`/admin/sequences/${card.id}` as Route}
                    className="sequence-card"
                    data-theme={card.theme}
                    aria-label={`${isSuper ? 'Edit' : 'Open'} ${card.name}`}
                  >
                    <SequenceCardFace
                      card={card}
                      brand={sampleBrand}
                      start={index}
                    />
                  </Link>
                  {card.hidden ? (
                    <span className="type-caption text-[var(--stone)]">
                      Hidden from stores
                    </span>
                  ) : null}
                </li>
              ))}
          </ul>
        </section>
      ))}
    </>
  )
}
