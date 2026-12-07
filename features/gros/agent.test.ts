import { describe, expect, it } from 'vitest'
import { finalAnswer, grosAgent, historyText } from './agent'
import { decisionSchema, emptyCheckpoint } from './agent-contract'
import { answerPlainText, readAnswer } from './answer'
describe('GROS assistant contracts', () => {
  it('retains the prior subject and body even when an explanation is long', () => {
    const body = JSON.stringify({
      format: 'gros-answer-v1',
      blocks: [{ type: 'text', text: 'Explanation. '.repeat(350) }],
      source: 'Brand',
      draft: {
        title: 'A note',
        subject: 'Original subject',
        preview: 'Original preview',
        body: 'The complete draft body.'
      }
    })
    expect(historyText(body)).toContain('Subject: Original subject')
    expect(historyText(body)).toContain('The complete draft body.')
    expect(historyText(body).length).toBeLessThanOrEqual(5000)
  })
  it('retains the real saved-work ID alongside the inline draft for follow-up edits', () => {
    const id = '00000000-0000-4000-8000-000000000101'
    const body = JSON.stringify({
      format: 'gros-answer-v1',
      blocks: [{ type: 'text', text: 'Explanation. '.repeat(350) }],
      source: 'Brand',
      draft: {
        title: 'A note',
        subject: 'One idea',
        preview: 'Details',
        body: 'The full email.'
      },
      artifacts: [{ id, kind: 'email', title: 'A note' }]
    })
    expect(historyText(body)).toContain(`work ID: ${id}`)
    expect(historyText(body)).toContain('The full email.')
    expect(historyText(body).length).toBeLessThanOrEqual(5000)
  })
  it('accepts open-ended answers and preserves follow-up context instead of a keyword fallback', () => {
    const prompt = grosAgent.task({
      question: 'Make it shorter',
      history: [
        {
          role: 'assistant',
          body: JSON.stringify({
            format: 'gros-answer-v1',
            blocks: [{ type: 'text', text: 'First draft' }],
            source: 'Brand'
          })
        }
      ],
      localTime: '2026-12-05T16:00:00',
      timezone: 'Asia/Kathmandu',
      checkpoint: emptyCheckpoint()
    })
    expect(JSON.parse(prompt).history[0].body).toContain('First draft')
    const decision = decisionSchema.parse({
      message: 'Here is a shorter version.',
      tools: [],
      draft: {
        title: 'A useful note',
        subject: 'One idea',
        preview: 'A little more detail',
        body: 'A shorter note.'
      },
      followUps: ['Make it warmer']
    })
    const body = JSON.stringify(finalAnswer(decision, emptyCheckpoint()))
    expect(readAnswer(body)?.draft?.body).toBe('A shorter note.')
    expect(answerPlainText(body)).toContain('Subject: One idea')
  })
  it('does not accept an arbitrary network tool or an injected URL as a resource ID', () => {
    const base = {
      message: 'Checking',
      tools: [{ name: 'fetch_url', question: null, id: null }],
      draft: null,
      followUps: []
    }
    expect(decisionSchema.safeParse(base).success).toBe(false)
    expect(
      decisionSchema.safeParse({
        ...base,
        tools: [
          { name: 'flow_detail', question: null, id: 'https://evil.example' }
        ]
      }).success
    ).toBe(false)
  })
  it('keeps a complete, parsable response within the database limit with a long artifact and evidence', () => {
    const checkpoint = emptyCheckpoint()
    checkpoint.observations = Array.from({ length: 12 }, () => ({
      tool: { name: 'analytics', question: null, id: null },
      label: 'Klaviyo analytics',
      data: { error: 'x'.repeat(350) }
    }))
    const decision = {
      actions: [],
      message: 'm'.repeat(5000),
      tools: [],
      followUps: ['f'.repeat(200)],
      draft: {
        title: 't'.repeat(120),
        subject: 's'.repeat(200),
        preview: 'p'.repeat(250),
        body: 'b'.repeat(3500)
      }
    }
    const answer = JSON.stringify(finalAnswer(decision, checkpoint))
    expect(answer.length).toBeLessThanOrEqual(8000)
    expect(readAnswer(answer)).not.toBeNull()
  })
  it('accounts for JSON escaping and workflow proposals when saving a long draft', () => {
    const draft = {
      title: 'A customer note',
      subject: 'A useful idea',
      preview: 'One thing to try',
      body: 'A complete draft.\n'.repeat(190)
    }
    const answer = JSON.stringify(
      finalAnswer(
        {
          message: 'A quoted explanation: "try this".\n'.repeat(145),
          tools: [],
          followUps: Array.from({ length: 3 }, () => 'f'.repeat(200)),
          draft,
          actions: Array.from({ length: 2 }, () => ({
            kind: 'change_goal' as const,
            campaign: '00000000-0000-4000-8000-000000000001',
            run: null,
            slot: null,
            value: 'g'.repeat(1000)
          }))
        },
        emptyCheckpoint()
      )
    )
    expect(answer.length).toBeLessThanOrEqual(8000)
    expect(readAnswer(answer)?.draft).toEqual(draft)
  })
  it('saves a valid answer even when every draft field needs JSON escaping', () => {
    const answer = JSON.stringify(
      finalAnswer(
        {
          message: 'A draft for you.',
          tools: [],
          followUps: [],
          actions: [],
          draft: {
            title: '"'.repeat(120),
            subject: '"'.repeat(200),
            preview: '"'.repeat(250),
            body: '"'.repeat(3500)
          }
        },
        emptyCheckpoint()
      )
    )
    expect(answer.length).toBeLessThanOrEqual(8000)
    expect(readAnswer(answer)?.draft?.body).toContain('Draft shortened')
  })
})
