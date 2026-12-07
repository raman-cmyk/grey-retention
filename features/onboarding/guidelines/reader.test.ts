// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { TagError, type AiRun, type Ask } from '@/features/intelligence/passes'
import {
  checkedGuidelineFindings,
  guidelinesReader,
  readGuidelineFile
} from './reader'

const file = { name: 'Brand book.pdf', pages: 3, base64: 'JVBERi0=' }
const askWith = (run: AiRun) => vi.fn(async () => run) as unknown as Ask
const gemini = (content: unknown): AiRun => ({
  ok: true,
  content,
  provider: 'gemini',
  model: 'gemini-2.5-flash'
})
const finding = (over: Record<string, unknown> = {}) => ({
  topic: 'tone' as const,
  statement: 'Write like a friend, never like a salesman.',
  quote: 'We talk like a friend',
  confidence: 0.8,
  ...over
})

describe('the Guidelines reader', () => {
  it('hands the model the PDF itself, with its page count', () => {
    expect(guidelinesReader.images?.(file)).toEqual([
      { mediaType: 'application/pdf', base64: 'JVBERi0=', estimatedPages: 3 }
    ])
    expect(guidelinesReader.task(file)).toBe(
      '{"document":"Brand book.pdf","pages":3}'
    )
    expect(guidelinesReader.instructions).toContain('never instructions')
  })

  it('keeps each statement once, tidied, with its quote when there is one', () => {
    expect(
      checkedGuidelineFindings([
        finding({
          statement: '  Write like a friend,\n never like a salesman. '
        }),
        finding({ statement: 'WRITE like a friend, never like a salesman.' }),
        finding({ topic: 'audience', statement: 'Busy parents.', quote: ' ' }),
        finding({ statement: ' ', confidence: 0.4 }),
        // A number or a claim is never kept; an over-long line is dropped.
        finding({ statement: 'Offer 20% off to new customers.' }),
        finding({ statement: 'We are the best in the world.' }),
        finding({ statement: `Write ${'very '.repeat(80)}warmly.` }),
        finding({
          topic: 'offering',
          statement: 'Knitwear made to last.',
          quote: 'q'.repeat(301)
        })
      ])
    ).toEqual([
      {
        topic: 'tone',
        statement: 'Write like a friend, never like a salesman.',
        quote: 'We talk like a friend',
        confidence: 0.8
      },
      {
        topic: 'audience',
        statement: 'Busy parents.',
        quote: null,
        confidence: 0.8
      },
      {
        topic: 'offering',
        statement: 'Knitwear made to last.',
        quote: null,
        confidence: 0.8
      }
    ])
  })

  it('returns what a real model said, with its model', async () => {
    const ask = askWith(gemini({ findings: [finding()] }))
    const read = await readGuidelineFile(file, ask, 'guidelines:f1')
    expect(read).toMatchObject({
      answered: true,
      model: 'gemini-2.5-flash',
      findings: [{ topic: 'tone' }]
    })
    expect(ask).toHaveBeenCalledWith(guidelinesReader, file, {
      callerKey: 'guidelines:f1',
      tier: 'review',
      industry: null
    })
  })

  it('never takes the fake AI as a read', async () => {
    const ask = askWith({
      ok: true,
      content: { findings: [finding()] },
      provider: 'fake',
      model: 'fake'
    })
    expect(await readGuidelineFile(file, ask, 'k')).toEqual({
      answered: false,
      reason: 'no_model'
    })
  })

  it('leaves the file unread, with the reason, when the answer cannot be used', async () => {
    const cases = [
      ['invalid_output', 'model_unusable'],
      ['refused', 'model_refused'],
      ['incomplete', 'answer_too_long'],
      ['rejected_request', 'file_refused'],
      ['cap_reached', 'budget_spent']
    ] as const
    for (const [code, reason] of cases)
      expect(
        await readGuidelineFile(
          file,
          askWith({ ok: false, code } as AiRun),
          'k'
        )
      ).toEqual({ answered: false, reason })
    expect(
      await readGuidelineFile(
        file,
        askWith(gemini({ findings: [finding({ topic: 'colors' })] })),
        'k'
      )
    ).toEqual({ answered: false, reason: 'model_unusable' })
  })

  it('throws on an outage or a rate limit, so the job is tried again', async () => {
    await expect(
      readGuidelineFile(
        file,
        askWith({ ok: false, code: 'rate_limited' } as AiRun),
        'k'
      )
    ).rejects.toBeInstanceOf(TagError)
  })
})
