import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('@/features/campaign-workspace/plan-approval-actions', () => ({
  approvePlan: vi.fn()
}))
vi.mock('./workflow-actions', () => ({ WorkflowActions: () => null }))
vi.mock('@/features/brand-rules/actions', () => ({ answerRuleOffer: vi.fn() }))
const offers = vi.hoisted(() => ({ addDiscountCode: vi.fn() }))
vi.mock('@/features/offers/actions', () => offers)
const holidays = vi.hoisted(() => ({
  addHolidayOnce: vi.fn(),
  addClosedDays: vi.fn()
}))
vi.mock('@/features/holidays/actions', () => holidays)
import { AnswerBody } from './answer-body'
import { answerPlainText, readAnswer } from './answer'
import { workspaceAnswer, type AnswerContext } from './workspace-answer'
import type { ResultLine } from '@/features/results/read-model'

afterEach(cleanup)

it('offers a hard rule under the answer, to the owner only (BRAND-RULES-001)', () => {
  const body = JSON.stringify({
    format: 'gros-answer-v1',
    blocks: [{ type: 'text', text: 'Changed.' }],
    source: '',
    rule: {
      id: '00000000-0000-4000-8000-000000000009',
      kind: 'dont',
      rule: 'Never say “cheap”.',
      words: ['cheap'],
      said: 'never say cheap'
    }
  })
  const { rerender } = render(<AnswerBody body={body} owner />)
  expect(screen.getByRole('button', { name: 'Save as a rule' })).toBeVisible()
  rerender(<AnswerBody body={body} />)
  expect(screen.queryByText('Never say “cheap”.')).toBeNull()
})

it('saves a discount code he named with one click, for the owner only (GROS-SMART-002)', async () => {
  offers.addDiscountCode.mockResolvedValue({ message: 'Added SPRING15.' })
  const answer = {
    format: 'gros-answer-v1',
    blocks: [{ type: 'text', text: 'Not saved yet.' }],
    source: ''
  }
  const body = JSON.stringify({
    ...answer,
    code: { code: 'SPRING15', percent: 15, expires: '2027-01-10' }
  })
  const { rerender } = render(<AnswerBody body={body} />)
  expect(screen.queryByRole('button', { name: /SPRING15/ })).toBeNull()
  rerender(<AnswerBody body={body} owner />)
  // Showing the button saves nothing.
  expect(offers.addDiscountCode).not.toHaveBeenCalled()
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Save SPRING15: 15% off, until 10 Jan 2027'
    })
  )
  await waitFor(() => expect(offers.addDiscountCode).toHaveBeenCalledOnce())
  const sent = offers.addDiscountCode.mock.calls[0]![1] as FormData
  expect(Object.fromEntries(sent)).toEqual({
    code: 'SPRING15',
    percent: '15',
    expires: '2027-01-10'
  })
  expect(await screen.findByText('Added SPRING15.')).toBeVisible()
  // A stored code that is not whole is left out; the reply still shows.
  const bad = { code: 'A!', percent: 15, expires: null }
  expect(
    readAnswer(JSON.stringify({ ...answer, code: bad }))?.code
  ).toBeUndefined()
})
it('adds a day he named to Holidays with one click, for the owner only (GROS-SMART-008)', async () => {
  holidays.addHolidayOnce.mockResolvedValue({ message: 'Added.' })
  const answer = {
    format: 'gros-answer-v1',
    blocks: [{ type: 'text', text: 'Not saved yet.' }],
    source: ''
  }
  const body = (event: unknown) => JSON.stringify({ ...answer, event })
  const yearly = {
    name: 'Brand anniversary',
    date: '2027-03-14',
    everyYear: true
  }
  const { rerender } = render(<AnswerBody body={body(yearly)} />)
  expect(screen.queryByRole('button', { name: /anniversary/ })).toBeNull()
  rerender(<AnswerBody body={body(yearly)} owner />)
  expect(holidays.addHolidayOnce).not.toHaveBeenCalled()
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Add to Holidays: Brand anniversary, 14 March, every year'
    })
  )
  await waitFor(() => expect(holidays.addHolidayOnce).toHaveBeenCalledOnce())
  const sent = holidays.addHolidayOnce.mock.calls[0]![1] as FormData
  expect(Object.fromEntries(sent)).toEqual({
    revision: '0',
    kind: 'event',
    name: 'Brand anniversary',
    date: '2027-03-14',
    repeats: 'on'
  })
  expect(await screen.findByText('Added.')).toBeVisible()
  // A stored day that is not whole is left out; the reply still shows.
  const bad = readAnswer(body({ ...yearly, date: 'soon' }))
  expect(bad?.event).toBeUndefined()
  expect(bad?.blocks).toHaveLength(1)
})
it('keeps his closed days free with one click, for the owner only (GROS-SMART-011)', async () => {
  holidays.addClosedDays.mockResolvedValue({ message: 'Saved.' })
  const days = { from: '2027-01-03', to: '2027-01-10' }
  const body = (closed: unknown) =>
    JSON.stringify({
      format: 'gros-answer-v1',
      blocks: [{ type: 'text', text: 'Not saved yet.' }],
      source: '',
      closed
    })
  const { rerender } = render(<AnswerBody body={body(days)} />)
  expect(screen.queryByRole('button', { name: /campaign emails/ })).toBeNull()
  rerender(<AnswerBody body={body(days)} owner />)
  expect(holidays.addClosedDays).not.toHaveBeenCalled()
  fireEvent.click(
    screen.getByRole('button', {
      name: 'No campaign emails: Sun 3 January to Sun 10 January 2027'
    })
  )
  await waitFor(() => expect(holidays.addClosedDays).toHaveBeenCalledOnce())
  const sent = holidays.addClosedDays.mock.calls[0]![1] as FormData
  expect(Object.fromEntries(sent)).toEqual(days)
  expect(await screen.findByText('Saved.')).toBeVisible()
  // Words the app could not check: how to write them, for him only.
  const help = JSON.stringify({
    ...JSON.parse(body(undefined)),
    closedHelp: true
  })
  rerender(<AnswerBody body={help} owner />)
  expect(screen.getByText(/closed 3 to 10 January\.$/)).toBeVisible()
  rerender(<AnswerBody body={help} />)
  expect(screen.queryByText(/closed 3 to 10 January\.$/)).toBeNull()
  expect(readAnswer(body({ from: 'soon' }))?.closed).toBeUndefined()
  expect(readAnswer(body({ from: 'soon' }))?.blocks).toHaveLength(1)
})
const context: AnswerContext = {
  campaigns: [
    {
      id: 'c1',
      title: 'Winter sale',
      goal: 'Introduce the winter range',
      copy_state: 'draft',
      calendar_state: 'proposed',
      delivery_state: 'not_ready'
    }
  ],
  results: [],
  currency: 'USD',
  checkedAt: null,
  selected: null
}
const result = (over: Partial<ResultLine> = {}): ResultLine => ({
  buildId: 'b1',
  subject: 'Winter favorites',
  plannedDay: '2026-12-05',
  emailType: 'offer',
  status: 'sent',
  statusText: 'Sent',
  edited: false,
  scheduledFor: null,
  sendStrategy: null,
  sentAt: '2026-12-05',
  final: true,
  complete: true,
  sample: false,
  ab: null,
  topSection: null,
  totals: {
    recipients: 100,
    opens: 30,
    clicks: 5,
    orders: 2,
    revenue: 60,
    openRate: 0.3,
    clickRate: 0.05
  },
  ...over
})

describe('Rich GROS replies', () => {
  it('renders actual numbers, a comparison table and an accessible bar chart', () => {
    const body = JSON.stringify(
      workspaceAnswer('Show performance', { ...context, results: [result()] })
    )
    render(<AnswerBody body={body} />)
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(screen.getByText('$60.00', { selector: 'dd' })).toBeInTheDocument()
    expect(screen.getByText('5.00%')).toBeInTheDocument()
    expect(screen.getByText('5 clicks')).toBeInTheDocument()
    expect(screen.getByText(/saved workspace data/)).toBeInTheDocument()
    expect(answerPlainText(body)).toContain(
      'Winter favorites | 100 | 5 | 5.00% | $60.00'
    )
  })
  it('does not turn missing revenue into zero or mix sample or unsent figures with real sends', () => {
    const real = result({ totals: { ...result().totals!, revenue: null } })
    const reply = workspaceAnswer('Revenue', {
      ...context,
      results: [real, result({ sample: true }), result({ status: 'draft' })]
    })
    const plain = answerPlainText(JSON.stringify(reply))
    expect(plain).toContain('1 sent email')
    expect(plain).toContain('Attributed revenue: Unavailable')
    expect(plain).not.toContain('$0')
  })
  it('states when results are absent, unread, or incomplete', () => {
    expect(
      answerPlainText(JSON.stringify(workspaceAnswer('Results', context)))
    ).toContain('no saved results')
    expect(
      answerPlainText(
        JSON.stringify(
          workspaceAnswer('Results', { ...context, results: null })
        )
      )
    ).toContain('couldn’t read')
    expect(
      answerPlainText(
        JSON.stringify(
          workspaceAnswer('Results', {
            ...context,
            results: [result({ complete: false })]
          })
        )
      )
    ).toContain('incomplete')
  })
  it('shows a scoped campaign table and process diagram without taking action', () => {
    const reply = workspaceAnswer('Show my campaign status', context)
    render(<AnswerBody body={JSON.stringify(reply)} />)
    expect(
      screen.getByRole('cell', { name: 'Winter sale' })
    ).toBeInTheDocument()
    cleanup()
    render(
      <AnswerBody
        body={JSON.stringify(workspaceAnswer('Explain the workflow', context))}
      />
    )
    expect(screen.getByRole('list')).toBeInTheDocument()
    expect(screen.getByText('Klaviyo draft')).toBeInTheDocument()
  })
  it('keeps unsupported questions honest and never interprets them as mutations', () => {
    const plain = answerPlainText(
      JSON.stringify(workspaceAnswer('Delete everything', context))
    )
    expect(plain).toContain('general-purpose AI')
    expect(plain).toContain('/plan')
  })
  it('renders Markdown headings, emphasis, lists and tables with no HTML execution', () => {
    const { container } = render(
      <AnswerBody
        body={
          '## Results\n**Great** news\n- A\n- B\n\n| Email | Clicks |\n| --- | --- |\n| Winter | 5 |\n<script>alert(1)</script>'
        }
      />
    )
    expect(screen.getByRole('heading', { name: 'Results' })).toBeInTheDocument()
    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('strong')).toHaveTextContent('Great')
  })
  it('keeps escaped and code-span pipes inside flow names without shifting their status', () => {
    render(
      <AnswerBody
        body={
          '| Flow | Status |\n| --- | --- |\n| Sample \\| Welcome | Live |\n| `Sample | Recovery` | Draft |'
        }
      />
    )
    const rows = screen.getAllByRole('row')
    expect(
      within(rows[1]!)
        .getAllByRole('cell')
        .map((c) => c.textContent)
    ).toEqual(['Sample | Welcome', 'Live'])
    expect(
      within(rows[2]!)
        .getAllByRole('cell')
        .map((c) => c.textContent)
    ).toEqual(['Sample | Recovery', 'Draft'])
  })
  it('preserves every value when a generated row contains unescaped extra separators', () => {
    render(
      <AnswerBody
        body={
          '| Flow | Status |\n| --- | --- |\n| Sample | Email | Welcome | Live |'
        }
      />
    )
    const cells = within(screen.getAllByRole('row')[1]!).getAllByRole('cell')
    expect(cells).toHaveLength(1)
    expect(cells[0]).toHaveAttribute('colspan', '2')
    expect(cells[0]).toHaveTextContent('Sample | Email | Welcome | Live')
  })
  it('rejects untrusted rich payloads, unsafe links, nonfinite charts, and malformed JSON', () => {
    expect(readAnswer('{bad')).toBeNull()
    expect(
      readAnswer(
        JSON.stringify({
          format: 'gros-answer-v1',
          source: 'test',
          blocks: [
            {
              type: 'links',
              items: [{ label: 'bad', href: 'javascript:alert(1)' }]
            }
          ]
        })
      )
    ).toBeNull()
    expect(
      readAnswer(
        JSON.stringify({
          format: 'gros-answer-v1',
          source: 'test',
          blocks: [
            {
              type: 'bars',
              title: 'test',
              unit: 'clicks',
              items: [{ label: 'bad', value: -1 }]
            }
          ]
        })
      )
    ).toBeNull()
  })
})
