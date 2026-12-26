import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { FilterForm } from './filter-form'
import { FilterPill } from './filter-pill'

afterEach(cleanup)

const pill = (value: string) => (
  <FilterPill
    name="season"
    label="Season"
    all="Any season"
    value={value}
    options={[{ value: 'halloween', label: 'halloween' }]}
  />
)

it('shows the empty option until a value is chosen, then marks it on', () => {
  const { unmount } = render(pill(''))
  const off = screen.getByRole<HTMLSelectElement>('combobox', {
    name: 'Season'
  })
  expect(off.selectedOptions[0]?.text).toBe('Any season')
  expect(off.className).not.toContain('bg-[var(--lime)]')
  unmount()
  render(pill('halloween'))
  const on = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Season' })
  expect(on.value).toBe('halloween')
  expect(on.className).toContain('bg-[var(--lime)]')
})

it('applies as soon as a value is picked', () => {
  const submit = vi
    .spyOn(HTMLFormElement.prototype, 'requestSubmit')
    .mockImplementation(() => {})
  render(<FilterForm action="/admin/templates">{pill('')}</FilterForm>)
  fireEvent.change(screen.getByRole('combobox', { name: 'Season' }), {
    target: { value: 'halloween' }
  })
  expect(submit).toHaveBeenCalledOnce()
  submit.mockRestore()
})
