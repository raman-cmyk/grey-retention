import type { RichAnswer } from './answer'
import type { ResultLine } from '@/features/klaviyo/results/read-model'

export type WorkspaceCampaign = {
  id: string
  title: string
  goal: string
  delivery_state: string
  copy_state: string
  calendar_state: string
}
export type AnswerContext = {
  campaigns: WorkspaceCampaign[]
  results: ResultLine[] | null
  currency: string | null
  checkedAt: string | null
  selected: string | null
}
const words = (value: string) => value.replaceAll('_', ' ')
const safe = (value: string) => value.slice(0, 180)

/** Deterministic reads, never model guesses or implicit campaign commands. */
export function workspaceAnswer(
  question: string,
  data: AnswerContext
): RichAnswer {
  const q = question.toLowerCase()
  const source =
    'Source: saved workspace data. This answer does not refresh Klaviyo or change campaigns.'
  const links = (
    label: string,
    href: string
  ): RichAnswer['blocks'][number] => ({
    type: 'links',
    items: [{ label, href }]
  })
  const campaigns = data.selected
    ? data.campaigns.filter((c) => c.id === data.selected)
    : data.campaigns
  if (
    /\b(revenue|results?|performance|clicks?|metrics?|sales|opens?|chart|table)\b/.test(
      q
    )
  ) {
    if (data.results === null)
      return {
        format: 'gros-answer-v1',
        blocks: [
          {
            type: 'text',
            text: 'I couldn’t read your saved results. Try again, or open Results to check the connection.'
          },
          links('Open Results', '/results')
        ],
        source
      }
    const real = data.results.filter(
      (r) => !r.sample && r.status === 'sent' && r.totals
    )
    if (!real.length)
      return {
        format: 'gros-answer-v1',
        blocks: [
          {
            type: 'text',
            text: 'There are no saved results from real sent emails yet. Once results arrive, I can show clicks, revenue, and email comparisons here.'
          },
          links('Open Results', '/results')
        ],
        source
      }
    // Counts describe delivered messages across campaigns, never unique people.
    const sum = (key: 'recipients' | 'clicks') =>
      real.reduce((n, r) => n + (r.totals?.[key] ?? 0), 0)
    const revenue = real.every((r) => r.totals?.revenue !== null)
      ? real.reduce((n, r) => n + (r.totals?.revenue ?? 0), 0)
      : null
    const money = (n: number | null) =>
      n === null
        ? 'Unavailable'
        : new Intl.NumberFormat(
            'en-US',
            data.currency
              ? { style: 'currency', currency: data.currency }
              : { maximumFractionDigits: 2 }
          ).format(n)
    const top = [...real]
      .sort((a, b) => (b.totals?.clicks ?? 0) - (a.totals?.clicks ?? 0))
      .slice(0, 5)
    return {
      format: 'gros-answer-v1',
      blocks: [
        {
          type: 'text',
          text: `Here’s the performance of **${real.length} sent email${real.length === 1 ? '' : 's'}** in the latest saved results. These are GROS-built emails, not all email revenue in your account.${data.selected ? ' This comparison covers the workspace; it is not limited to your selected campaign.' : ''}`
        },
        {
          type: 'metrics',
          items: [
            {
              label: 'Recipients across sends',
              value: sum('recipients').toLocaleString(),
              note: 'Sum across emails; not unique people'
            },
            {
              label: 'Clicks',
              value: sum('clicks').toLocaleString(),
              note: 'Unique clicks per email, summed'
            },
            {
              label: 'Attributed revenue',
              value: money(revenue),
              note: data.currency ?? 'Currency has not been confirmed'
            }
          ]
        },
        {
          type: 'bars',
          title: 'Emails with the most clicks',
          unit: 'clicks',
          items: top.map((r) => ({
            label: safe(r.subject ?? 'Untitled email'),
            value: r.totals?.clicks ?? 0
          }))
        },
        {
          type: 'table',
          title: 'Email comparison',
          columns: ['Email', 'Recipients', 'Clicks', 'Click rate', 'Revenue'],
          rows: top.map((r) => [
            safe(r.subject ?? 'Untitled email'),
            (r.totals?.recipients ?? 0).toLocaleString(),
            (r.totals?.clicks ?? 0).toLocaleString(),
            r.totals?.clickRate == null
              ? 'Unavailable'
              : `${(r.totals.clickRate * 100).toFixed(2)}%`,
            money(r.totals?.revenue ?? null)
          ])
        },
        {
          type: 'text',
          text: real.some((r) => !r.final || !r.complete)
            ? 'Some results are still updating or incomplete. Treat these as the latest saved figures.'
            : 'These saved results have finished their reporting checks.'
        },
        links('Explore all results', '/results')
      ],
      source:
        source +
        (data.checkedAt ? ` Last results check: ${data.checkedAt}.` : ''),
      followUps: ['Show my campaign status', 'Explain the email workflow']
    }
  }
  if (/\b(workflow|process|diagram|steps|how.*works?)\b/.test(q))
    return {
      format: 'gros-answer-v1',
      blocks: [
        {
          type: 'text',
          text: 'Here’s how an email moves through GROS. Open the relevant workspace to inspect or edit each part.'
        },
        {
          type: 'steps',
          title: 'From idea to results',
          items: [
            {
              label: 'Plan',
              detail: 'Choose the goal, audience, offer, and date.'
            },
            {
              label: 'Build',
              detail:
                'Create copy and design using your brand context and real products.'
            },
            {
              label: 'Check',
              detail: 'Review the content, audience, links, and discount rules.'
            },
            {
              label: 'Klaviyo draft',
              detail: 'Inspect the draft before choosing when to schedule it.'
            },
            {
              label: 'Learn',
              detail: 'Read the saved results after the email is sent.'
            }
          ]
        },
        {
          type: 'links',
          items: [
            { label: 'Open your plan', href: '/plan' },
            { label: 'View results', href: '/results' }
          ]
        }
      ],
      source,
      followUps: ['Show my campaign status', 'Show my saved performance']
    }
  if (
    /\b(campaign|plan|status|block|ready|email|draft|next)\b/.test(q) ||
    data.selected
  ) {
    if (!campaigns.length)
      return {
        format: 'gros-answer-v1',
        blocks: [
          {
            type: 'text',
            text: 'There are no campaigns in this saved workspace view yet. Start a plan, then ask me to show its status here.'
          },
          links('Open your plan', '/plan')
        ],
        source
      }
    const matches = campaigns.filter((c) => q.includes(c.title.toLowerCase()))
    const shown = matches.length ? matches : campaigns
    const needs = shown.filter((c) =>
      ['failed', 'blocked'].includes(c.delivery_state)
    )
    return {
      format: 'gros-answer-v1',
      blocks: [
        {
          type: 'text',
          text: `Here’s the saved status for **${shown.length} campaign${shown.length === 1 ? '' : 's'}**${data.selected ? ' in your selected context' : ''}.`
        },
        {
          type: 'metrics',
          items: [
            { label: 'Campaigns shown', value: String(shown.length) },
            {
              label: 'Scheduled',
              value: String(
                shown.filter((c) => c.delivery_state === 'scheduled').length
              )
            },
            { label: 'Delivery issues', value: String(needs.length) }
          ]
        },
        {
          type: 'table',
          title: 'Campaign status',
          columns: ['Campaign', 'Goal', 'Copy', 'Delivery'],
          rows: shown
            .slice(0, 8)
            .map((c) => [
              safe(c.title),
              safe(c.goal) || 'Not set',
              words(c.copy_state),
              words(c.delivery_state)
            ])
        },
        {
          type: 'text',
          text: needs.length
            ? 'Next step: open your plan to inspect the delivery issues before scheduling.'
            : 'Next step: open your plan to review the current drafts and choose what to build next.'
        },
        links('Open your plan', '/plan')
      ],
      source:
        source +
        ` Up to ${data.campaigns.length} recent campaigns are available in this view.`,
      followUps: ['Show my saved performance', 'Explain the email workflow']
    }
  }
  return {
    format: 'gros-answer-v1',
    blocks: [
      {
        type: 'text',
        text: 'I can show your saved campaign status, compare email results, and explain the email workflow. Ask me **“Show my campaign status”** or **“Show my saved performance.”**\n\nFor building an email or an audience, open the relevant workspace. I don’t have a general-purpose AI answer for this question yet.'
      },
      {
        type: 'links',
        items: [
          { label: 'Build an email', href: '/plan' },
          { label: 'Explore inspiration', href: '/inspiration' },
          { label: 'Choose an audience', href: '/audiences' }
        ]
      }
    ],
    source,
    followUps: [
      'Show my campaign status',
      'Show my saved performance',
      'Explain the email workflow'
    ]
  }
}
