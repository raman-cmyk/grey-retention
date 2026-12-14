import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./design-model-actions', () => ({
  setDesignStepModel: vi.fn(),
  setDesignAllowance: vi.fn()
}))
import { resolveDesignChoices } from '@/features/ai/design-models'
import { DesignModelsCard } from './design-models-screen'

afterEach(cleanup)

const settings = {
  choices: resolveDesignChoices(
    [{ step: 'reference_design', model: 'gemini-4-carbon', reasoning: 'high' }],
    {} as NodeJS.ProcessEnv
  ),
  allowanceMicro: 3_000_000
}

describe('design models card (PHOTO-TAG-001)', () => {
  it('shows each design step’s model, where the choice came from, and the allowance', () => {
    render(<DesignModelsCard settings={settings} isSuper={false} />)
    const table = screen.getByRole('table', { name: 'Design models' })
    expect(table).toHaveTextContent('Design builder')
    expect(table).toHaveTextContent('gemini-4-carbon')
    expect(table).toHaveTextContent('Chosen here')
    expect(table).toHaveTextContent('gemini-4-hydrogen')
    expect(table).toHaveTextContent('Default')
    expect(screen.getByText('One design may spend up to $3.00')).toBeVisible()
    expect(screen.queryByText('Change the allowance')).toBeNull()
  })

  it('lets a super admin choose any priced model and the allowance', () => {
    render(<DesignModelsCard settings={settings} isSuper />)
    expect(document.querySelectorAll('details')).toHaveLength(5)
    expect(screen.getByText('Change the allowance')).toBeInTheDocument()
    const select = screen.getAllByRole('combobox', { hidden: true })[0]!
    expect(
      within(select).getByRole('option', {
        name: /gemini-4-neon/,
        hidden: true
      })
    ).toBeInTheDocument()
  })

  it('says plainly when the settings cannot be read', () => {
    render(<DesignModelsCard settings={null} isSuper />)
    expect(
      screen.getByText('The design model settings could not be read just now.')
    ).toBeVisible()
  })
})
