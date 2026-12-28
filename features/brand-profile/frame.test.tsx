import { cleanup, render, screen, within } from '@testing-library/react'
import { afterAll, describe, expect, it } from 'vitest'
import { needsOf } from '@/tests/fixtures/needs'
import { BrandFrame, partsThatWait } from './frame'
import { textOn } from './sample-email'

// After the whole file: “keeps the menu when the brand could not be read” still
// finds the menu of the test before it (the frame hides it without a brand).
afterAll(async () => {
  cleanup()
  // React may still have work queued; let it run while there is a window.
  await new Promise((done) => setTimeout(done, 50))
})

describe('the Brand menu (UI-BRAND-8)', () => {
  it('points at the parts that wait for this person only', () => {
    const needs = needsOf({
      offerLimit: { percent: null },
      claude: { state: 'none' }
    })
    expect([...partsThatWait(needs, 'owner')]).toEqual(['offers'])
    // Staff cannot set the limit, so nothing points them at it.
    expect(partsThatWait(needs, 'staff').has('offers')).toBe(false)
    expect(partsThatWait(null, 'owner').size).toBe(0)
    expect(partsThatWait(needsOf(), 'owner').size).toBe(0)
  })

  it('shows the brand, how ready it is, and the open part', () => {
    render(
      <BrandFrame
        current="look"
        menu={{
          name: 'Cedar Lane',
          logo: null,
          needs: needsOf(),
          role: 'owner'
        }}
      >
        <p>The look</p>
      </BrandFrame>
    )
    const menu = within(screen.getByRole('navigation', { name: 'Brand' }))
    expect(screen.getByRole('navigation', { name: 'Brand' })).toHaveTextContent(
      'Cedar Lane15 of 15 ready'
    )
    expect(menu.getByRole('link', { name: 'Look' })).toHaveAttribute(
      'aria-current',
      'page'
    )
    expect(menu.queryByRole('img', { name: 'Needs you' })).toBeNull()
    expect(
      screen.getByRole('heading', { name: 'Look', level: 2 })
    ).toBeVisible()
    expect(screen.getByText('The look')).toBeVisible()
  })

  it('keeps the menu when the brand could not be read', () => {
    render(
      <BrandFrame current="overview" menu={null}>
        <p>It did not open</p>
      </BrandFrame>
    )
    expect(
      within(screen.getByRole('navigation', { name: 'Brand' })).getAllByRole(
        'link'
      )
    ).toHaveLength(9)
    expect(screen.getByText('It did not open')).toBeVisible()
  })
})

describe('the sample email', () => {
  it('picks words that can be read on the main color', () => {
    expect(textOn('#14401F')).toBe('#FFFFFF')
    expect(textOn('#B9F26C')).not.toBe('#FFFFFF')
    expect(textOn('not a color')).toBe('#FFFFFF')
  })
})
