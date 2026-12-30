import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react'
import {
  installDialogPolyfill,
  pressEscapeOn
} from '@/tests/helpers/dialog-polyfill'
import { SeeSteps, playMs } from './walk-steps'

const page = (step: string) => `<section data-gros-section="${step}"></section>`
const popup = `<style>[data-gros-section="hook"]{}</style>${['game', 'won', 'signup', 'phone', 'success'].map(page).join('')}<script>'data-gros-section="ask"'</script>`

const names = () =>
  within(screen.getByRole('list', { name: 'Steps' }))
    .getAllByRole('button')
    .map((b) => b.textContent)
const now = () =>
  within(screen.getByRole('list', { name: 'Steps' }))
    .getAllByRole('button')
    .find((b) => b.getAttribute('aria-current') === 'step')?.textContent
const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }))
const frame = () =>
  screen.getByTitle('Spin to win, step by step') as HTMLIFrameElement
/** What the popup's own frame says to the page. */
const say = (data: object) =>
  act(() => {
    window.dispatchEvent(
      new MessageEvent('message', {
        source: frame().contentWindow,
        data: { gros: 'popup', v: 1, ...data }
      })
    )
  })
const open = (code: string | null = 'WIN20') => {
  render(<SeeSteps name="Spin to win" document={popup} code={code} />)
  press('See the steps: Spin to win')
}

beforeEach(() => {
  installDialogPolyfill()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    }
  )
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('POP-WALK-001: see the steps of a popup', () => {
  it("lists only this popup's pages and walks them with Next and Back", () => {
    open()
    expect(names()).toEqual([
      '1Game',
      '2Reward',
      '3Email',
      '4Phone',
      '5Your code'
    ])
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled()
    for (const step of ['2Reward', '3Email', '4Phone', '5Your code']) {
      press('Next')
      expect(now()).toBe(step)
    }
    press('Back')
    expect(now()).toBe('4Phone')
    press('Email')
    expect(now()).toBe('3Email')
  })
  it('tells the popup which page to show', () => {
    open()
    const sent = vi.spyOn(frame().contentWindow!, 'postMessage')
    say({ type: 'ready' })
    press('Next')
    expect(sent).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: 'preview_step',
        step: 'won',
        code: 'WIN20'
      }),
      '*'
    )
  })
  it('follows an owner who plays the popup himself', () => {
    open()
    say({ type: 'ready' })
    say({ type: 'step', step: 'won' })
    expect(now()).toBe('2Reward')
  })
  it('gives a fresh game when he goes back to it, on the same screen size', () => {
    open()
    press('Mobile')
    const before = frame()
    press('Next')
    expect(frame()).toBe(before)
    press('Back')
    expect(now()).toBe('1Game')
    expect(frame()).not.toBe(before)
    expect(screen.getByRole('button', { name: 'Mobile' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  })
  it('starts again after the last page', () => {
    open(null)
    press('Thanks')
    press('Start again')
    expect(now()).toBe('1Game')
  })
  it('plays by itself, once', () => {
    vi.useFakeTimers()
    open()
    press('Play it')
    for (const step of ['2Reward', '3Email', '4Phone', '5Your code']) {
      act(() => void vi.advanceTimersByTime(playMs))
      expect(now()).toBe(step)
    }
    act(() => void vi.advanceTimersByTime(playMs))
    expect(screen.getByRole('button', { name: 'Play it' })).toBeVisible()
  })
  it('closes with Escape, also when it is pressed inside the popup', () => {
    open()
    pressEscapeOn(screen.getByRole('dialog') as HTMLDialogElement)
    expect(screen.queryByRole('dialog')).toBeNull()
    press('See the steps: Spin to win')
    say({ type: 'close', reason: 'escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('shows no button without a popup to walk', () => {
    render(<SeeSteps name="Empty" document="" />)
    expect(screen.queryByRole('button')).toBeNull()
  })
})
