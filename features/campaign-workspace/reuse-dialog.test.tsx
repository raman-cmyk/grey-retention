import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
const sync = vi.hoisted(() => vi.fn())
vi.mock('@/features/connections/status-store', () => ({ syncKlaviyo: sync }))
import type { CampaignCard } from './contracts'
import { ReuseDialog } from './reuse-dialog'

const card: CampaignCard = {
  id: 'klaviyo-sent-MSG',
  title: 'G | Cyber Monday',
  channel: 'email_design',
  state: 'sent',
  date: '2026-12-01',
  time: '18:30',
  subject: 'Cyber',
  html: null,
  text: null,
  href: '/results',
  klaviyoCampaignId: 'CMP',
  klaviyoMessageId: 'MSG'
}
const audiences = [
  { id: 'S180', label: 'Engaged 180 Days' },
  { id: 'S90', label: 'Engaged 90 Days' }
]
let went: string[] | null
let posts: (() => Promise<unknown>)[]
const ask = vi.fn()
const close = vi.fn()
const show = () =>
  render(
    <ReuseDialog
      card={card}
      cards={[
        card,
        { ...card, id: 'next', state: 'scheduled', date: '2026-12-30' }
      ]}
      today="2026-12-29"
      timezone="America/New_York"
      audiences={audiences}
      close={close}
    />
  )
const body = (n: number) => JSON.parse(ask.mock.calls[n]![0])
beforeEach(() => {
  vi.clearAllMocks()
  went = ['S90']
  posts = [async () => ({ state: 'scheduled', url: 'https://k.test/1' })]
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    if (init?.method !== 'POST') return { json: async () => ({ sentTo: went }) }
    ask(init.body)
    const answer = await posts.shift()!()
    return { json: async () => answer }
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const segment = (name: string) => screen.findByDisplayValue(name)
const press = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }))

it('asks only for the day and segment, with the same segment and the next free day chosen', async () => {
  show()
  expect(await segment('Engaged 90 Days')).toBeVisible()
  expect(screen.getByLabelText('Date')).toHaveValue('2026-12-31')
  expect(screen.getByLabelText(/^Time/)).toHaveValue('18:30')
  expect(screen.queryByText(/products/i)).toBeNull()
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'S180' } })
  press('Schedule')
  expect(
    await screen.findByRole('heading', { name: 'Scheduled in Klaviyo' })
  ).toBeVisible()
  expect(body(0)).toMatchObject({
    op: 'schedule',
    message: 'MSG',
    audience: 'S180',
    date: '2026-12-31',
    time: '18:30',
    again: false
  })
  expect(sync).toHaveBeenCalledWith(true)
})
it('keeps one key for the same choice and takes a new one after a change', async () => {
  posts = Array.from({ length: 3 }, () => async () => ({ error: 'Taken day.' }))
  show()
  await segment('Engaged 90 Days')
  press('Schedule')
  expect(await screen.findByRole('alert')).toHaveTextContent('Taken day.')
  press('Schedule')
  await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(2))
  expect(body(1)).toMatchObject({ key: body(0).key, again: true })
  await screen.findByRole('alert')
  fireEvent.change(screen.getByLabelText('Date'), {
    target: { value: '2027-01-04' }
  })
  press('Schedule')
  await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(3))
  expect(body(2).key).not.toBe(body(0).key)
  expect(body(2).again).toBe(false)
})
it('only checks after a lost answer', async () => {
  posts = [
    async () => {
      throw new Error('lost')
    },
    async () => ({ state: 'scheduled', url: null })
  ]
  show()
  await segment('Engaged 90 Days')
  press('Schedule')
  await screen.findByRole('heading', { name: 'Check this in Klaviyo' })
  press('Check again')
  await screen.findByRole('heading', { name: 'Scheduled in Klaviyo' })
  expect(body(1)).toMatchObject({ op: 'check', key: body(0).key })
})
it('chooses nothing when it went to a segment GROS may not send to', async () => {
  went = ['VIP']
  show()
  expect(
    await screen.findByText(/did not go to an Engaged 90 or 180/)
  ).toBeVisible()
  expect(screen.getByRole('combobox')).toHaveValue('')
})
