import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { ActionForm, SubmitButton } from './action-form'

afterEach(cleanup)

const action = async () => ({ message: 'Saved.' })

describe('controls that need JavaScript', () => {
  it('are disabled in the server HTML, before the page is interactive', () => {
    const html = renderToString(
      <ActionForm action={action}>
        <SubmitButton>Save</SubmitButton>
      </ActionForm>
    )
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const save = [...doc.querySelectorAll('button')].find(
      (b) => b.textContent === 'Save'
    )
    expect(save?.disabled).toBe(true)
  })

  it('work once the page runs in the browser', async () => {
    render(
      <ActionForm action={action}>
        <SubmitButton>Save</SubmitButton>
      </ActionForm>
    )
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Saved.')).toBeVisible()
  })

  it('keep their own disabled state', () => {
    render(
      <ActionForm action={action}>
        <SubmitButton disabled>Save</SubmitButton>
      </ActionForm>
    )
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })
})
