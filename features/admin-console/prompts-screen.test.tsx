import {
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./actions', () => ({ savePrompt: vi.fn(), usePrompt: vi.fn() }))
import type { AgentEntry } from './agents'
import { PromptScreen, PromptsScreen, type TierModel } from './prompts-screen'
import { auditWords } from './words'

afterEach(cleanup)

const tiers: TierModel[] = [
  {
    tier: 'label',
    provider: 'gemini',
    model: 'gemini-2.5-flash-lite',
    setting: 'GEMINI_LABEL_MODEL',
    ready: true
  },
  {
    tier: 'copy',
    provider: 'gemini',
    model: 'gemini-3.5-flash-lite',
    setting: 'GEMINI_COPY_MODEL',
    ready: true
  },
  {
    tier: 'plan',
    provider: 'gemini',
    model: 'gemini-3.8-flash',
    setting: 'GEMINI_PLAN_MODEL',
    ready: true
  },
  {
    tier: 'review',
    provider: 'gemini',
    model: 'gemini-3.5-flash-lite',
    setting: 'GEMINI_REVIEW_MODEL',
    ready: false
  }
]
const tagger: AgentEntry = {
  key: 'section-tagger',
  label: 'Section tagger',
  does: 'Tags blocks.',
  stage: 'Block library',
  codeVersion: 'tags-v2',
  purpose: 'label',
  instructions: 'Tag the section of the email, one family only.',
  locked: null,
  tierFixed: false
}
const writer: AgentEntry = {
  ...tagger,
  key: 'copywriter',
  label: 'Copywriter',
  stage: 'Building an email',
  instructions: null,
  locked: 'Built per email.'
}
const v = (n: number, codeVersion: string) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  n,
  codeVersion,
  instructions: `Edited instructions number ${n}, long enough.`,
  purpose: 'plan' as const,
  note: `Note ${n}`,
  at: '2026-12-08T01:00:00Z',
  by: 'sam@example.test'
})

describe('the agents list (ADM-PROMPTS)', () => {
  it('shows each agent with the tier and instructions in use, and the models', () => {
    render(
      <PromptsScreen
        tiers={tiers}
        entries={[tagger, writer]}
        stages={['Building an email', 'Block library']}
        prompts={{
          super: true,
          active: [
            {
              agent: 'section-tagger',
              versionId: v(2, 'tags-v2').id,
              n: 2,
              codeVersion: 'tags-v2',
              purpose: 'plan',
              updatedAt: '2026-12-08T01:00:00Z',
              by: 'sam@example.test'
            }
          ],
          counts: { 'section-tagger': 2 }
        }}
        usage={null}
      />
    )
    fireEvent.click(screen.getByText('Models and technical settings'))
    const library = screen.getByRole('table', { name: 'Block library agents' })
    expect(within(library).getByText('Edit 2')).toBeInTheDocument()
    expect(within(library).getByText('Planning')).toBeInTheDocument()
    expect(within(library).getByText('gemini-3.8-flash')).toBeInTheDocument()
    const build = screen.getByRole('table', {
      name: 'Building an email agents'
    })
    expect(within(build).getByText('Built per email')).toBeInTheDocument()
    expect(
      within(screen.getByRole('table', { name: 'Model per tier' })).getByText(
        'GEMINI_PLAN_MODEL'
      )
    ).toBeInTheDocument()
  })

  it('says an edit stopped when the code changed', () => {
    render(
      <PromptsScreen
        tiers={tiers}
        entries={[tagger]}
        stages={['Block library']}
        prompts={{
          super: false,
          active: [
            {
              agent: 'section-tagger',
              versionId: v(1, 'tags-v1').id,
              n: 1,
              codeVersion: 'tags-v1',
              purpose: 'plan',
              updatedAt: '2026-12-08T01:00:00Z',
              by: null
            }
          ],
          counts: {}
        }}
        usage={null}
      />
    )
    expect(screen.getByText('Edit 1 stopped: code changed')).toBeInTheDocument()
    // The code's own tier runs, not the stopped edit's.
    expect(
      within(
        screen.getByRole('table', { name: 'Block library agents' })
      ).getByText('Labels')
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Only a super admin can change instructions/)
    ).toBeInTheDocument()
  })
})

describe('one agent (ADM-PROMPTS)', () => {
  it('shows the edit in use, keeps the form closed, and lists versions', () => {
    const versions = [v(2, 'tags-v2'), v(1, 'tags-v1')]
    render(
      <PromptScreen
        entry={tagger}
        versions={{ super: true, activeId: versions[0]!.id, versions }}
        tiers={tiers}
        use={null}
        shown={null}
      />
    )
    expect(
      screen.getByRole('heading', { name: 'Instructions in use: edit 2' })
    ).toBeInTheDocument()
    expect(
      screen.getByText('Edited instructions number 2, long enough.', {
        selector: 'pre'
      })
    ).toBeVisible()
    expect(screen.getByText('Edit instructions')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Back to code' })).toBeVisible()
    const editForm = screen
      .getByRole('button', { name: 'Save and use', hidden: true })
      .closest('form')!
    expect(editForm.querySelector('input[name=shown]')).toHaveValue(
      v(2, 'tags-v2').id
    )
    expect(editForm.querySelector('input[name=codeVersion]')).toHaveValue(
      'tags-v2'
    )
    const table = screen.getByRole('table', { name: 'Saved versions' })
    expect(within(table).getByText('In use')).toBeInTheDocument()
    // Version 1 was for older code: it cannot be put in use.
    expect(within(table).queryByRole('button')).toBeNull()
    expect(within(table).getByText(/for old code tags-v1/)).toBeInTheDocument()
  })

  it('reads an older version on request, and never offers edits to agents built per email', () => {
    const versions = [v(2, 'tags-v2'), v(1, 'tags-v1')]
    const { unmount } = render(
      <PromptScreen
        entry={tagger}
        versions={{ super: true, activeId: null, versions }}
        tiers={tiers}
        use={null}
        shown={1}
      />
    )
    expect(
      screen.getByRole('heading', { name: 'Version 1' })
    ).toBeInTheDocument()
    expect(screen.getByText('Edited instructions number 1, long enough.'))
    expect(screen.queryByText('Edit instructions')).toBeNull()
    unmount()
    render(
      <PromptScreen
        entry={writer}
        versions={{ super: true, activeId: null, versions: [] }}
        tiers={tiers}
        use={null}
        shown={null}
      />
    )
    expect(screen.queryByText('Edit instructions')).toBeNull()
    expect(screen.queryByRole('table', { name: 'Saved versions' })).toBeNull()
  })

  it('logs saves, uses and resets in words', () => {
    expect(
      auditWords('prompt_saved', 'section-tagger', {
        version: 3,
        note: 'Stricter'
      })
    ).toBe('Saved version 3 of the Section tagger instructions: Stricter')
    expect(auditWords('prompt_used', 'brief-writer', { version: 2 })).toBe(
      'Put version 2 of the Brief writer instructions back in use'
    )
    expect(auditWords('prompt_reset', 'brief-writer', {})).toBe(
      'Put the Brief writer back on its instructions in code'
    )
  })
})
