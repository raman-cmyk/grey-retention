import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

const save = vi.hoisted(() => vi.fn())
vi.mock('./actions', () => ({ saveTone: save }))
import { ToneSliders } from './sliders'

afterEach(() => {
  cleanup()
  save.mockReset()
})
const step = (name: string) => screen.getByRole('button', { name })
const tone = { formality: 2, energy: null, warmth: null }

describe('ToneSliders (UI-BRAND-12)', () => {
  it('saves the step he picks; the picked one again takes it back', async () => {
    save.mockResolvedValue({})
    render(<ToneSliders tone={tone} owner />)
    expect(step('Formality 2 of 5')).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(step('Energy 4 of 5'))
    await userEvent.click(step('Formality 2 of 5'))
    expect(save.mock.calls).toEqual([
      ['energy', 4],
      ['formality', null]
    ])
  })
  it('goes back and says so when a step is not saved', async () => {
    save.mockResolvedValue({ error: 'Not saved.' })
    render(<ToneSliders tone={tone} owner />)
    await userEvent.click(step('Warmth 5 of 5'))
    expect(await screen.findByText('Not saved.')).toBeVisible()
    expect(step('Warmth 5 of 5')).toHaveAttribute('aria-pressed', 'false')
  })
  it('lets staff look only', () => {
    render(<ToneSliders tone={tone} owner={false} />)
    expect(step('Warmth 5 of 5')).toBeDisabled()
  })
})
