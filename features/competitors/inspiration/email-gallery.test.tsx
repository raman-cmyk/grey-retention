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
import type { LibraryItem } from '@/features/competitors/library/reference-library/model'
import { originalPreviewHtml } from '@/features/competitors/inbox/original-preview-html'
import { EmailGallery, type GalleryEmail } from './email-gallery'
import { hoverPreviewMessage } from './hover-preview'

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

it('scrolls the isolated original on hover without replacing it, resets on leave and still opens the script-free viewer', async () => {
  const html = originalPreviewHtml('<p>Long original</p>')
  render(
    <EmailGallery items={[entry(item('hover', { original: { html } }))]} />
  )
  const card = screen.getByRole('button', {
    name: 'View full email: Collection hover'
  })
  const frame = screen.getByTitle<HTMLIFrameElement>(
    'Preview: Collection hover'
  )
  const srcdoc = frame.getAttribute('srcdoc')
  const post = vi.spyOn(frame.contentWindow!, 'postMessage')
  fireEvent.pointerEnter(card, { pointerType: 'mouse' })
  expect(post).toHaveBeenLastCalledWith(
    { type: hoverPreviewMessage, active: true },
    '*'
  )
  fireEvent.load(frame)
  expect(post).toHaveBeenLastCalledWith(
    { type: hoverPreviewMessage, active: true },
    '*'
  )
  fireEvent.pointerLeave(card)
  expect(post).toHaveBeenLastCalledWith(
    { type: hoverPreviewMessage, active: false },
    '*'
  )
  expect(frame).toHaveAttribute('srcdoc', srcdoc)
  expect(frame).toHaveAttribute('sandbox', 'allow-scripts')
  fireEvent.click(card)
  const full = screen.getByTitle('Full email: Collection hover')
  expect(full).toHaveAttribute('sandbox', '')
  expect(full).toHaveAttribute('srcdoc', html)
  post.mockRestore()
})

it('scrolls screenshot fallbacks once on hover and cancels on leave, reduced motion and unmount', () => {
  const cancel = vi.fn()
  const animate = vi.fn(() => ({ cancel }))
  let reduced = false
  vi.stubGlobal('matchMedia', () => ({
    matches: reduced,
    addEventListener() {},
    removeEventListener() {}
  }))
  try {
    const { unmount } = render(
      <EmailGallery
        items={[
          entry(
            item('shot-hover', {
              screenshot: {
                url: 'https://cdn.example/long.jpg',
                width: 600,
                height: 3000
              }
            })
          )
        ]}
      />
    )
    const card = screen.getByRole('button', {
      name: 'View full email: Collection shot-hover'
    })
    const content = screen.getByRole('img').parentElement!
    Object.defineProperties(card, {
      clientWidth: { value: 200 },
      clientHeight: { value: 500 }
    })
    Object.defineProperties(content, {
      scrollHeight: { value: 1000 },
      animate: { value: animate }
    })
    fireEvent.pointerEnter(card)
    expect(animate).toHaveBeenCalledWith(
      [{ transform: 'translateY(0)' }, { transform: 'translateY(-500px)' }],
      { duration: (500 / 30) * 1000, easing: 'linear', fill: 'forwards' }
    )
    fireEvent.pointerLeave(card)
    expect(cancel).toHaveBeenCalledOnce()
    reduced = true
    fireEvent.pointerEnter(card)
    expect(animate).toHaveBeenCalledOnce()
    fireEvent.pointerLeave(card)
    reduced = false
    fireEvent.pointerEnter(card)
    expect(animate).toHaveBeenCalledTimes(2)
    unmount()
    expect(cancel).toHaveBeenCalledTimes(2)
  } finally {
    vi.unstubAllGlobals()
  }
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
