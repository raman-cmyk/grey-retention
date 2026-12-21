import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./actions', () => ({
  saveDesignPreferences: vi.fn(async () => ({ message: 'Saved.' }))
}))

import { saveDesignPreferences } from './actions'
import { DesignCard } from './design-card'
import type { DesignView } from './design'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const view: DesignView = {
  prefs: { style: 'pictures', photos: 'framed', textEmails: 'never' },
  saved: true,
  revision: 4
}

describe('DesignCard (BDI-003)', () => {
  it('shows the owner his saved choices and saves new ones', async () => {
    const user = userEvent.setup()
    render(<DesignCard view={view} editor assistant="GROS" />)
    expect(screen.getByLabelText('What comes first')).toHaveValue('pictures')
    expect(screen.getByLabelText('Main photo')).toHaveValue('framed')
    expect(screen.getByLabelText('Text emails')).toHaveValue('never')
    await user.selectOptions(screen.getByLabelText('What comes first'), 'words')
    await user.click(
      screen.getByRole('button', { name: 'Save design preferences' })
    )
    const sent = vi.mocked(saveDesignPreferences).mock.calls[0]![1] as FormData
    expect(Object.fromEntries(sent.entries())).toMatchObject({
      style: 'words',
      photos: 'framed',
      textEmails: 'never',
      revision: '4'
    })
    expect(
      screen.getByRole('link', { name: 'Open Brand book' })
    ).toHaveAttribute('href', '/brand/book')
    expect(
      screen.getByRole('link', { name: 'Add a design you like' })
    ).toHaveAttribute('href', '/inspiration/add')
  })

  it('shows the newly saved choices after a save, never the old ones', async () => {
    const user = userEvent.setup()
    const { rerender } = render(
      <DesignCard view={view} editor assistant="GROS" />
    )
    await user.selectOptions(screen.getByLabelText('What comes first'), 'words')
    await user.click(
      screen.getByRole('button', { name: 'Save design preferences' })
    )
    // The page comes back with the saved choice and the next revision.
    rerender(
      <DesignCard
        view={{
          ...view,
          prefs: { ...view.prefs, style: 'words' },
          revision: 5
        }}
        editor
        assistant="GROS"
      />
    )
    expect(screen.getByLabelText('What comes first')).toHaveValue('words')
  })

  it('gives staff the choices in words, without Save', () => {
    render(<DesignCard view={view} editor={false} assistant="Ava" />)
    expect(
      screen.getByText('Pictures first: big photos, few words')
    ).toBeInTheDocument()
    expect(
      screen.getByText('Never: every email is designed')
    ).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('starts on “Let … choose” before he saves, and says when it could not be read', () => {
    render(
      <DesignCard
        view={{
          prefs: { style: 'auto', photos: 'auto', textEmails: 'auto' },
          saved: false,
          revision: 0
        }}
        editor
        assistant="Ava"
      />
    )
    expect(screen.getByLabelText('What comes first')).toHaveValue('auto')
    expect(screen.getByLabelText('Main photo')).toHaveValue('auto')
    expect(
      screen.getAllByRole('option', { name: 'Let Ava choose' })
    ).toHaveLength(2)
    cleanup()
    render(<DesignCard view={null} editor assistant="GROS" />)
    expect(
      screen.getByText(/could not read your design preferences/)
    ).toBeInTheDocument()
  })
})
