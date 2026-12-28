import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { CampaignDesign } from './campaign-design'
import type { CampaignCard } from './contracts'

const card = (messageId: string): CampaignCard => ({
  id: `klaviyo-sent-${messageId}`,
  title: 'Cyber Monday',
  channel: 'email_design',
  state: 'sent',
  date: '2026-12-01',
  time: '00:11',
  subject: 'Last hours',
  html: null,
  text: null,
  href: '/results',
  klaviyoMessageId: messageId
})
const answer = (body: unknown, ok = true) =>
  vi.fn(async () => ({ ok, json: async () => body }) as Response)

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('shows the email Klaviyo sent, in a frame that runs nothing', async () => {
  const get = answer({ state: 'ready', html: '<h1>Last hours</h1>' })
  vi.stubGlobal('fetch', get)
  render(<CampaignDesign card={card('Msg1')} />)
  expect(screen.getByRole('status')).toHaveTextContent('Getting the email')
  const frame = await screen.findByTitle('Cyber Monday design')
  expect(frame).toHaveAttribute('sandbox', '')
  expect(frame).toHaveAttribute('srcdoc', '<h1>Last hours</h1>')
  // Opened again: at once, without asking Klaviyo again.
  cleanup()
  render(<CampaignDesign card={card('Msg1')} />)
  expect(screen.getByTitle('Cyber Monday design')).toBeInTheDocument()
  expect(get).toHaveBeenCalledTimes(1)
})

it('says why the email is missing and tries again', async () => {
  vi.stubGlobal('fetch', answer({ state: 'failed', reason: 'busy' }))
  render(<CampaignDesign card={card('Msg2')} />)
  expect(await screen.findByText(/Klaviyo is busy/)).toBeInTheDocument()
  vi.stubGlobal('fetch', answer({ state: 'ready', html: '<p>Hi</p>' }))
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByTitle('Cyber Monday design')).toBeInTheDocument()
})

it('never asks Klaviyo when GROS has its own copy', () => {
  const get = answer({})
  vi.stubGlobal('fetch', get)
  render(<CampaignDesign card={{ ...card('Msg3'), html: '<p>Ours</p>' }} />)
  expect(screen.getByTitle('Cyber Monday design')).toBeInTheDocument()
  expect(get).not.toHaveBeenCalled()
})
