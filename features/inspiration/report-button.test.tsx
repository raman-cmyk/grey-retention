import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import {
  ActionAnswers,
  type ActionResult,
  type ServerAction
} from '@/components/gros/action'
import { ReportButton } from './report-button'

describe('Competitor report feedback', () => {
  it('keeps progress inside the button, blocks double clicks and contains its answer', async () => {
    let finish!: (result: ActionResult) => void
    const action = vi.fn<ServerAction>(
      () =>
        new Promise<ActionResult>((resolve) => {
          finish = resolve
        })
    )
    render(
      <ActionAnswers>
        <section aria-label="Brand">
          <ReportButton
            action={action}
            domain="northwind.example"
            name="Northwind"
            hasReport={false}
          />
        </section>
      </ActionAnswers>
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Write report now: Northwind' })
    )
    const button = screen.getByRole('button', {
      name: 'Writing report: Northwind'
    })
    expect(button).toBeDisabled()
    expect(within(button).getByText('Writing report…')).toBeInTheDocument()
    expect(screen.queryByText('Working…')).toBeNull()
    await userEvent.click(button)
    expect(action).toHaveBeenCalledOnce()
    expect(action.mock.calls[0]?.[1]).toBeInstanceOf(FormData)
    const form = action.mock.calls[0]![1] as FormData
    expect(form.get('domain')).toBe('northwind.example')
    await act(async () => finish({ message: 'Report written.' }))
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Write report now: Northwind' })
      ).toBeEnabled()
    )
    const answer = screen.getByText('Report written.')
    expect(answer).toHaveClass('sr-only')
    expect(screen.getByRole('region', { name: 'Brand' })).toContainElement(
      answer
    )
  })

  it('shows failures beside this brand and lets the next click succeed', async () => {
    const action = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network failed'))
      .mockResolvedValueOnce({ message: 'Report ready.' })
    render(
      <ReportButton
        action={action}
        domain="northwind.example"
        name="Northwind"
        hasReport
      />
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Update report: Northwind' })
    )
    expect(
      await screen.findByText('The report could not be loaded. Try again.')
    ).not.toHaveClass('sr-only')
    await userEvent.click(
      screen.getByRole('button', { name: 'Update report: Northwind' })
    )
    expect(await screen.findByText('Report ready.')).toHaveClass('sr-only')
    expect(
      screen.queryByText('The report could not be loaded. Try again.')
    ).toBeNull()
    expect(action).toHaveBeenCalledTimes(2)
  })
})
