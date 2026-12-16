// @vitest-environment node
import { it, expect, vi } from 'vitest'
import sharp from 'sharp'
vi.mock('server-only', () => ({}))
import { openAiVisionAllowance } from './openai-vision'
import { responsesRequestBody } from './openai'
import { runAi } from '@/features/ai/run'
import { InMemoryBudgetLedger } from '@/features/ai/budget-ledger'
const tenantId = '11111111-1111-4111-8111-111111111111'
const request = {
  system: 'Compare the two actual design images.',
  user: 'Reference then native result.',
  maxOutputTokens: 100,
  temperature: 0,
  responseKind: 'json' as const,
  schema: { name: 'review', definition: { type: 'object' } }
}
it('opts in to real image payloads and reserves decoded pixels before dispatch, while keeping default calls text-only', async () => {
  const image = {
    mediaType: 'image/png' as const,
    base64: (
      await sharp({
        create: { width: 600, height: 100, channels: 3, background: 'white' }
      })
        .png()
        .toBuffer()
    ).toString('base64')
  }
  const tokens = await openAiVisionAllowance([image])
  expect(tokens).toBe(19 * 4 * 16 + 1024)
  expect(() =>
    responsesRequestBody({
      ...request,
      model: 'gpt-6.1-terra',
      images: [image]
    })
  ).toThrow('rejected_request')
  const body = JSON.parse(
    responsesRequestBody(
      { ...request, model: 'gpt-6.1-terra', images: [image] },
      { imageDetail: 'high' }
    )
  )
  expect(body.input[0].content[1]).toMatchObject({
    type: 'input_image',
    detail: 'high',
    image_url: 'data:image/png;base64,' + image.base64
  })
  const ledger = new InMemoryBudgetLedger(10000000),
    fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            status: 'completed',
            usage: { input_tokens: 1000, output_tokens: 10 },
            output: [
              {
                type: 'message',
                content: [{ type: 'output_text', text: '{"pass":true}' }]
              }
            ]
          })
        )
    )
  const result = await runAi(
    {
      tenantId,
      callerKey: 'clone-test-review',
      purpose: 'review',
      request: { ...request, images: [image] }
    },
    {
      ledger,
      fetch: fetcher,
      openAiVision: true,
      env: {
        NODE_ENV: 'test',
        AI_V2_PROVIDER: 'openai',
        OPENAI_API_KEY: 'test-not-real'
      }
    }
  )
  expect(result).toMatchObject({ ok: true, provider: 'openai', settled: true })
  expect(fetcher).toHaveBeenCalledOnce()
  expect([...ledger.reservations.values()][0].estimateMicro).toBeGreaterThan(
    19 * 4 * 16
  )
})
it('rejects undecodable pixels and documents before any provider call', async () => {
  await expect(
    openAiVisionAllowance([
      {
        mediaType: 'image/png',
        base64: Buffer.from('not a picture').toString('base64')
      }
    ])
  ).rejects.toMatchObject({ billing: 'none' })
  await expect(
    openAiVisionAllowance([{ mediaType: 'application/pdf', base64: 'AAAA' }])
  ).rejects.toMatchObject({ billing: 'none' })
})
