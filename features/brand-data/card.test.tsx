import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { BrandDataCard } from './card'
import { coverage, type CoverageInput } from './coverage'

const input: CoverageInput = {
  logo: { onLight: true, onDark: false },
  colors: 0,
  siteFonts: 0,
  kitFonts: 0,
  designTokens: { site: 0, owner: 0 },
  photos: { site: { product: 0, lifestyle: 0 }, catalog: 0 },
  products: { count: 0, bestsellers: 0, live: false },
  maxDiscount: null,
  codes: 0,
  topics: {},
  sources: ['site'],
  owner: { positioning: 'none', voice: 'none' },
  book: null
}

afterEach(cleanup)

describe('BrandDataCard', () => {
  it('shows the count and each item in words, with a fix for the owner', () => {
    const c = coverage(input)
    render(<BrandDataCard input={input} owner assistant="GROS" />)
    expect(
      screen.getByText(
        `GROS has ${c.found} of the ${c.total} things it can collect today to write your emails.`
      )
    ).toBeInTheDocument()
    const offers = screen.getByRole('list', { name: 'Offers and shipping' })
    const discount = within(offers).getByText('Biggest discount').closest('li')!
    expect(
      within(discount).getByText(
        'Missing · Not set: GROS offers no discount until you set it'
      )
    ).toBeInTheDocument()
    expect(
      within(discount).getByRole('link', { name: 'Open Settings' })
    ).toHaveAttribute('href', '/settings')
    expect(screen.getByText('Found · From your website')).toBeInTheDocument()
  })

  it('gives staff the same list without buttons', () => {
    render(<BrandDataCard input={input} owner={false} assistant="GROS" />)
    expect(screen.queryAllByRole('link')).toHaveLength(0)
    expect(screen.getByText('Product cut-outs')).toBeInTheDocument()
  })

  it('uses the assistant’s name', () => {
    render(<BrandDataCard input={input} owner assistant="Ava" />)
    expect(
      screen.getByText(/^Ava has \d+ of the \d+ things/)
    ).toBeInTheDocument()
  })

  it('says plainly when the list could not be read, with Try again', () => {
    render(<BrandDataCard input={null} owner assistant="GROS" />)
    expect(
      screen.getByText(
        'We could not read your brand data just now. Your brand details are safe.'
      )
    ).toBeInTheDocument()
    expect(screen.queryByRole('list')).toBeNull()
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute(
      'href',
      '/brand'
    )
  })

  it('puts what the owner can add first and folds the whole list away', () => {
    const { container } = render(
      <BrandDataCard
        input={{
          logo: { onLight: false, onDark: false },
          colors: 0,
          siteFonts: 0,
          kitFonts: 0,
          designTokens: { site: 0, owner: 0 },
          photos: { site: { product: 0, lifestyle: 0 }, catalog: 0 },
          products: { count: 0, bestsellers: 0, live: false },
          maxDiscount: null,
          codes: 0,
          topics: {},
          sources: [],
          owner: { positioning: 'none', voice: 'none' },
          book: null
        }}
        owner
        assistant="GROS"
      />
    )
    const todo = screen.getByRole('list', { name: 'What you can add now' })
    expect(
      within(todo).getAllByRole('link', { name: 'Open Settings' }).length
    ).toBeGreaterThan(0)
    // Nothing later or found is in the short list.
    expect(within(todo).queryByText('Product cut-outs')).toBeNull()
    const whole = container.querySelector('details')!
    expect(whole.open).toBe(false)
    expect(
      within(whole).getByText(/^See the whole list \(\d+ things\)$/)
    ).toBeInTheDocument()
    expect(within(whole).getByText('Product cut-outs')).toBeInTheDocument()
  })
})
