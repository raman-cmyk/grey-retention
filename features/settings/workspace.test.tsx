import {
  cleanup,
  render,
  screen,
  waitFor,
  within
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SettingsWorkspace, type SettingsPanel } from './workspace'
import { sectionForAnchor, settingsSectionOf } from './sections'

const panels: SettingsPanel[] = [
  { id: 'general', content: <p>Account details</p> },
  {
    id: 'campaigns',
    content: (
      <label>
        Unfinished goal
        <input name="goal" />
      </label>
    )
  },
  { id: 'connections', content: <h3 id="klaviyo">Klaviyo account</h3> },
  { id: 'team', content: <p>Workspace members</p> },
  { id: 'help', content: <h3 id="support">Ask for help</h3> }
]
const menu = () =>
  within(screen.getByRole('navigation', { name: 'Settings sections' }))
beforeEach(() => {
  window.history.replaceState(null, '', '/settings')
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(cleanup)

describe('organized Settings', () => {
  it('shows one section at a time and only offers sections supplied by the server', () => {
    render(<SettingsWorkspace panels={panels} />)
    expect(
      menu()
        .getAllByRole('link')
        .map((link) => link.textContent)
    ).toEqual([
      'General',
      'Campaign rules',
      'Connections',
      'Team & access',
      'Help & feedback'
    ])
    expect(menu().queryByRole('link', { name: 'Activity' })).toBeNull()
    expect(screen.getByRole('region', { name: 'General' })).toBeVisible()
    expect(screen.queryByRole('region', { name: 'Campaign rules' })).toBeNull()
  })

  it('keeps edits when switching sections and follows browser Back and Forward', async () => {
    const user = userEvent.setup()
    render(<SettingsWorkspace panels={panels} />)
    await user.click(menu().getByRole('link', { name: 'Campaign rules' }))
    await user.type(screen.getByLabelText('Unfinished goal'), '25000')
    await user.click(menu().getByRole('link', { name: 'General' }))
    expect(window.location.search).toBe('?section=general')
    window.history.back()
    await waitFor(() =>
      expect(screen.getByLabelText('Unfinished goal')).toBeVisible()
    )
    expect(screen.getByLabelText('Unfinished goal')).toHaveValue('25000')
    expect(
      menu().getByRole('link', { name: 'Campaign rules' })
    ).toHaveAttribute('aria-current', 'page')
    window.history.forward()
    await waitFor(() =>
      expect(screen.getByRole('region', { name: 'General' })).toBeVisible()
    )
  })

  it('opens a bookmarked section and legacy Klaviyo/support anchors', async () => {
    window.history.replaceState(null, '', '/settings?section=team')
    const { unmount } = render(
      <SettingsWorkspace panels={panels} initialSection="team" />
    )
    expect(screen.getByRole('region', { name: 'Team & access' })).toBeVisible()
    unmount()
    window.history.replaceState(null, '', '/settings#klaviyo')
    render(<SettingsWorkspace panels={panels} />)
    expect(screen.getByRole('region', { name: 'Connections' })).toBeVisible()
    window.location.hash = 'support'
    await waitFor(() =>
      expect(
        screen.getByRole('region', { name: 'Help & feedback' })
      ).toBeVisible()
    )
  })

  it('falls back safely when a bookmarked section is unavailable', () => {
    window.history.replaceState(null, '', '/settings?section=activity')
    render(<SettingsWorkspace panels={panels} initialSection="activity" />)
    expect(screen.getByRole('region', { name: 'General' })).toBeVisible()
    expect(menu().queryByRole('link', { name: 'Activity' })).toBeNull()
    expect(settingsSectionOf(['team'])).toBeNull()
    expect(settingsSectionOf('unrecognized')).toBeNull()
    expect(sectionForAnchor('#constructor')).toBeNull()
    expect(sectionForAnchor('#klaviyo-mcp')).toBe('connections')
    expect(sectionForAnchor('#requests')).toBe('help')
  })
})
