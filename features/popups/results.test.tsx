import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { PopupResults } from './results'

afterEach(cleanup)
type View = Parameters<typeof PopupResults>[0]['view']
const view = (over: object = {}) =>
  ({
    popup: { id: 'p1' },
    stats: null,
    answers: [],
    alerts: [],
    lift: null,
    testing: null,
    tested: 0,
    ...over
  }) as unknown as View

describe('a live popup’s results', () => {
  it('claims no rate before anyone saw it, and links no tests', () => {
    render(<PopupResults view={view()} />)
    expect(screen.getByText('–')).toBeVisible()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(screen.queryByText('What they told you')).not.toBeInTheDocument()
  })
  it('shows what tests did, and where a missing store line is', () => {
    render(
      <PopupResults
        view={view({
          lift: '12% more sign-ups',
          alerts: [{ kind: 'not_showing', message: 'Not seen for a day.' }]
        })}
      />
    )
    expect(screen.getByText('12% more sign-ups')).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'See what GROS tested' })
    ).toHaveAttribute('href', '/popups/p1/tests')
    expect(
      screen.getByRole('link', { name: 'Show me the line' })
    ).toHaveAttribute('href', '/popups/p1/ready?line=1')
  })
})
