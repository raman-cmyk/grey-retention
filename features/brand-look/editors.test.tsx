import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ logo: vi.fn(), colors: vi.fn(), fonts: vi.fn() }))
vi.mock('./actions', () => ({
  saveBrandLogo: m.logo,
  saveBrandColors: m.colors,
  saveBrandFonts: m.fonts
}))
import { ColorsEditor, FontsEditor, LogoEditor } from './editors'

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})
const press = (name: string) =>
  userEvent.click(screen.getByRole('button', { name }))

describe('the look’s editors (UI-BRAND-6)', () => {
  it('saves a logo as soon as he picks the file', async () => {
    m.logo.mockResolvedValue({ message: 'Logo saved.' })
    render(<LogoEditor appearance="dark" has={false} own={false} />)
    expect(screen.queryByRole('button', { name: /website/ })).toBeNull()
    await userEvent.upload(
      screen.getByLabelText('Add logo for dark backgrounds'),
      new File(['x'], 'logo.png', { type: 'image/png' })
    )
    expect(await screen.findByText('Logo saved.')).toBeVisible()
    expect(m.logo.mock.calls[0]![1].get('appearance')).toBe('dark')
  })

  it('goes back to the website’s logo', async () => {
    m.logo.mockResolvedValue({})
    render(<LogoEditor appearance="light" has own />)
    await press('Use my website’s logo for light backgrounds')
    expect(m.logo.mock.calls[0]![1].get('reset')).toBe('1')
  })

  it('changes, removes, adds and orders colors, then closes', async () => {
    m.colors.mockResolvedValue({ message: 'Colors saved.' })
    render(
      <ColorsEditor colors={['#111111', '#222222']} revision={4} editable />
    )
    await press('Edit colors')
    await press('Make main: color 2')
    await press('Remove: color 2')
    await press('Add a color')
    const added = screen.getByRole('textbox', { name: 'Color 2' })
    await userEvent.clear(added)
    await userEvent.type(added, '#abc')
    await press('Save colors')
    expect(await screen.findByText('Colors saved.')).toBeVisible()
    const sent: FormData = m.colors.mock.calls[0]![1]
    expect(sent.getAll('color')).toEqual(['#222222', '#ABC'])
    expect(sent.get('revision')).toBe('4')
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('asks for the main color from the ones found, and saves it with one click (UI-BRAND-12)', async () => {
    m.colors.mockResolvedValue({ message: 'Colors saved.' })
    render(
      <ColorsEditor
        colors={[]}
        found={['#1d3b2f', '#c45b3c']}
        main={null}
        revision={4}
        editable
      />
    )
    expect(screen.getByText(/found 2 colors on your website/)).toBeVisible()
    await press('Main color: #C45B3C')
    const sent: FormData = m.colors.mock.calls[0]![1]
    expect(sent.getAll('color')).toEqual(['#c45b3c', '#1d3b2f'])
    expect(sent.get('revision')).toBe('4')
  })

  it('never asks staff, or an owner who picked his main color', () => {
    const colors = ['#1d3b2f', '#c45b3c']
    render(
      <ColorsEditor colors={colors} main={null} revision={4} editable={false} />
    )
    render(
      <ColorsEditor colors={colors} main="#1d3b2f" revision={4} editable />
    )
    expect(screen.queryByRole('button', { name: /^Main color/ })).toBeNull()
  })

  it('sends the version he opened, not one that arrived meanwhile', async () => {
    m.colors.mockResolvedValue({ error: 'Changed in another window.' })
    const { rerender } = render(
      <ColorsEditor colors={['#111111']} revision={4} editable />
    )
    await press('Edit colors')
    rerender(<ColorsEditor colors={['#999999']} revision={5} editable />)
    await press('Save colors')
    expect(await screen.findByText('Changed in another window.')).toBeVisible()
    expect(m.colors.mock.calls[0]![1].get('revision')).toBe('4')
  })

  it('stays open with the reason when a save is refused', async () => {
    m.colors.mockResolvedValue({ error: 'Not a color.' })
    render(<ColorsEditor colors={[]} revision={0} editable />)
    await press('Add colors')
    await press('Save colors')
    expect(await screen.findByText('Not a color.')).toBeVisible()
    expect(screen.getByRole('textbox', { name: 'Color 1' })).toBeVisible()
  })

  it('offers fonts only when there is a choice, and never to staff', async () => {
    const fonts = [{ family: 'Canela', use: 'Headings' }]
    const choice = { families: ['Canela', 'Inter'], heading: null, body: null }
    const { rerender } = render(
      <FontsEditor fonts={fonts} choice={choice} editable={false} />
    )
    expect(screen.queryByRole('button')).toBeNull()
    rerender(
      <FontsEditor
        fonts={fonts}
        choice={{ ...choice, families: ['Canela'] }}
        editable
      />
    )
    expect(screen.queryByRole('button')).toBeNull()
    m.fonts.mockResolvedValue({ message: 'Fonts saved.' })
    rerender(<FontsEditor fonts={fonts} choice={choice} editable />)
    await press('Edit fonts')
    await userEvent.selectOptions(screen.getByLabelText('Text'), 'Inter')
    await press('Save fonts')
    expect(await screen.findByText('Fonts saved.')).toBeVisible()
    expect(m.fonts.mock.calls[0]![1].get('body')).toBe('Inter')
  })
})
