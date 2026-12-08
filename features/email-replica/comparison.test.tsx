import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ReplicaComparison } from './comparison'
describe('replica design review', () => {
  it('shows the original beside the brand draft and switches both to a phone width', () => {
    render(
      <ReplicaComparison
        html="<p>Our brand</p>"
        reference={{ html: '<p>The reference</p>', image: null }}
      />
    )
    const original = screen.getByTitle('Reference')
    const draft = screen.getByTitle('Your brand')
    expect(original).toHaveAttribute('sandbox', '')
    expect(draft).toHaveAttribute('sandbox', '')
    expect(draft).toHaveStyle({ width: '600px' })
    fireEvent.click(screen.getByRole('button', { name: 'Phone' }))
    expect(original).toHaveStyle({ width: '375px' })
    expect(draft).toHaveStyle({ width: '375px' })
  })
})
