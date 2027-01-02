import { NavigationLink as Link } from '@/components/gros/navigation-link'
import {
  fitting,
  needsWords,
  type WinnerFrom,
  type WinningIdeas
} from '@/features/winning-ideas/contract'
import { PlanChoice } from './month-choice'

/** "From “Santa hid the code” · 90 orders · $3,600". */
function fromWords(was: WinnerFrom) {
  const money =
    was.revenue && was.currency
      ? new Intl.NumberFormat('en-US', {
          style: 'currency',
          currency: was.currency,
          maximumFractionDigits: 0
        }).format(was.revenue)
      : ''
  return [
    `From “${was.title}”`,
    was.orders
      ? was.orders.toLocaleString('en-US') +
        (was.orders === 1 ? ' order' : ' orders')
      : was.clickRate
        ? Math.round(was.clickRate * 1000) / 10 + '% clicked'
        : '',
    money
  ]
    .filter(Boolean)
    .join(' · ')
}

/** WIN-IDEAS-001: new ideas for the month, built on his best past emails. */
export function WinningIdeasChoice({
  monthName,
  read,
  again,
  picked,
  pick
}: {
  monthName: string
  /** Null while GROS makes them. */
  read: WinningIdeas | null
  again: () => void
  picked: readonly string[]
  pick: (id: string, on: boolean) => void
}) {
  const ideas = read ? fitting(read.ideas) : []
  if (ideas.length)
    return (
      <div className="month-choices month-winners">
        {ideas.map(({ id, from, idea }) => (
          <PlanChoice
            key={id}
            label={idea.title}
            detail={idea.how}
            note={[fromWords(from), needsWords[idea.needs]]
              .filter(Boolean)
              .join(' · ')}
            on={picked.includes(id)}
            change={(on) => pick(id, on)}
          />
        ))}
      </div>
    )
  return (
    <p role="status" className="month-hint">
      {!read ? (
        'Finding ideas in your best emails…'
      ) : read.state === 'unavailable' ? (
        read.why === 'not_connected' ? (
          <>
            Connect Klaviyo to build on your best emails.{' '}
            <Link href="/settings?section=connections">Open connections</Link>
          </>
        ) : read.why === 'ai_off' ? (
          'GROS’s AI is not connected here.'
        ) : (
          <>
            GROS could not read your best emails just now.{' '}
            <button type="button" className="month-again" onClick={again}>
              Try again
            </button>
          </>
        )
      ) : (
        `No past email fits ${monthName} yet.`
      )}
    </p>
  )
}
