import {
  cleanup,
  act,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { ActionButton } from '@/components/gros/action'
import {
  installDialogPolyfill,
  pressEscapeOn
} from '@/tests/helpers/dialog-polyfill'
import type { LibraryItem } from '@/features/library/reference-library/model'
import { EmailGallery, type GalleryEmail } from './email-gallery'

beforeAll(installDialogPolyfill)
afterEach(cleanup)
const item = (id: string, over: Partial<LibraryItem> = {}): LibraryItem => ({
  id,
  source: 'competitor',
  tab: 'competitors',
  title: `Collection ${id}`,
  domain: 'cedar.example',
  from: 'Cedar',
  format: 'design',
  text: 'The complete saved text',
  preview: null,
  at: '2026-11-20T12:00:00Z',
  sample: false,
  ...over
})
const entry = (email: LibraryItem): GalleryEmail => ({
  email,
  date: '20 Nov 2026',
  action: <a href="/inspiration/use?reference=example">Use this design</a>,
  help: 'Choose a planned campaign next.',
  brandHref: '/inspiration?brand=cedar.example'
})

it('mounts only the first six original frames until another preview approaches the viewport', async () => {
  const callbacks: IntersectionObserverCallback[] = []
  const disconnect = vi.fn()
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback) {
        callbacks.push(callback)
      }
      observe() {}
      disconnect = disconnect
    }
  )
  try {
    render(
      <EmailGallery
        items={Array.from({ length: 12 }, (_, i) =>
          entry(item(String(i), { original: { html: '<p>Original</p>' } }))
        )}
      />
    )
    expect(document.querySelectorAll('iframe')).toHaveLength(6)
    expect(screen.queryByTitle('Preview: Collection 6')).toBeNull()
    await act(async () =>
      callbacks[0]!(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver
      )
    )
    expect(screen.getByTitle('Preview: Collection 6')).toBeInTheDocument()
    expect(document.querySelectorAll('iframe')).toHaveLength(7)
    expect(disconnect).toHaveBeenCalled()
  } finally {
    vi.unstubAllGlobals()
  }
})

it('reads originals in a protected viewer, switches widths, moves between results and returns with Escape', async () => {
  const user = userEvent.setup()
  const html = '<p>Original design</p>'
  render(
    <EmailGallery
      items={[
        entry(item('a', { original: { html }, note: 'One clear offer.' })),
        entry(item('b'))
      ]}
    />
  )
  const preview = screen.getByTitle('Preview: Collection a')
  expect(preview).toHaveAttribute('sandbox', '')
  expect(preview).toHaveAttribute('referrerpolicy', 'no-referrer')
  await user.click(
    screen.getByRole('button', { name: 'View full email: Collection a' })
  )
  const viewer = screen.getByRole('dialog', { name: 'Collection a' })
  expect(
    within(viewer).getByRole('button', { name: 'Previous email' })
  ).toBeDisabled()
  expect(within(viewer).getByText('1 of 2')).toBeInTheDocument()
  expect(
    within(viewer).getByRole('link', { name: 'Use this design' })
  ).toHaveAttribute('href', '/inspiration/use?reference=example')
  expect(
    within(viewer).getByRole('link', { name: 'More from this brand' })
  ).toHaveAttribute('href', '/inspiration?brand=cedar.example')
  const frame = within(viewer).getByTitle('Full email: Collection a')
  expect(frame).toHaveAttribute('srcdoc', html)
  expect(frame).toHaveAttribute('sandbox', '')
  expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer')
  await user.click(
    within(viewer).getByRole('button', { name: 'Phone preview' })
  )
  expect(frame.parentElement).toHaveStyle({ width: '375px' })
  expect(
    within(viewer).getByRole('button', { name: 'Phone preview' })
  ).toHaveAttribute('aria-pressed', 'true')
  await user.click(within(viewer).getByRole('button', { name: 'Next email' }))
  expect(screen.getByRole('dialog', { name: 'Collection b' })).toBe(viewer)
  expect(
    within(viewer).getByText('The complete saved text')
  ).toBeInTheDocument()
  expect(
    within(viewer).getByText(
      'Original design unavailable. Showing its saved text.'
    )
  ).toBeInTheDocument()
  expect(
    within(viewer).getByRole('button', { name: 'Next email' })
  ).toBeDisabled()
  fireEvent.keyDown(viewer, { key: 'ArrowLeft' })
  expect(screen.getByRole('dialog', { name: 'Collection a' })).toBe(viewer)
  expect(
    within(viewer).getByTitle('Full email: Collection a').parentElement
  ).toHaveStyle({ width: '375px' })
  pressEscapeOn(viewer as HTMLDialogElement)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByTitle('Full email: Collection a')).toBeNull()
  expect(screen.getAllByRole('listitem')).toHaveLength(2)
  await user.click(
    screen.getByRole('button', { name: 'View full email: Collection a' })
  )
  expect(
    screen.getByTitle('Full email: Collection a').parentElement
  ).toHaveStyle({ width: '375px' })
})

it('opens every fallback from its subject, retains the device while moving, and closes explicitly', async () => {
  const user = userEvent.setup()
  render(
    <EmailGallery
      items={[
        entry(
          item('shot', {
            screenshot: {
              url: 'https://cdn.example/email.jpg',
              width: 600,
              height: 2000
            }
          })
        )
      ]}
    />
  )
  await user.click(screen.getByRole('button', { name: 'Collection shot' }))
  const viewer = screen.getByRole('dialog')
  expect(within(viewer).getByRole('img')).toHaveAttribute(
    'src',
    'https://cdn.example/email.jpg'
  )
  await user.click(
    within(viewer).getByRole('button', { name: 'Back to results' })
  )
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('shows follow failures inside the open viewer, beside the decision', async () => {
  const user = userEvent.setup()
  const follow = vi.fn(async () => ({
    error: 'This brand could not be followed. Try again.'
  }))
  render(
    <EmailGallery
      items={[
        {
          ...entry(item('follow')),
          action: <ActionButton action={follow} label="Follow brand" />
        }
      ]}
    />
  )
  await user.click(
    screen.getByRole('button', { name: 'View full email: Collection follow' })
  )
  const viewer = screen.getByRole('dialog')
  await user.click(within(viewer).getByRole('button', { name: 'Follow brand' }))
  expect(
    await within(viewer).findByText(
      'This brand could not be followed. Try again.'
    )
  ).toBeInTheDocument()
  expect(follow).toHaveBeenCalledTimes(1)
})
