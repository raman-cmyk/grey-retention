import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import SetupLoading from '@/app/(gros)/setup/loading'
import WorkspaceLoading from '@/app/(gros-auth)/onboarding/loading'

afterEach(cleanup)

describe('onboarding route loading', () => {
  it.each([
    [SetupLoading, 'Opening setup', 10],
    [WorkspaceLoading, 'Opening workspace', 2]
  ] as const)(
    'keeps the setup frame without a second main landmark',
    (Loading, words, count) => {
      const { container } = render(<Loading />)
      expect(screen.getByText(words)).toBeVisible()
      expect(screen.getAllByRole('listitem')).toHaveLength(count)
      expect(container.querySelector('main')).toBeNull()
      expect(container.querySelector('[aria-busy="true"]')).not.toBeNull()
      expect(screen.queryByRole('link')).toBeNull()
    }
  )
})
