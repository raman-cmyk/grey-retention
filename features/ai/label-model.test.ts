// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { aiSetup, aiTakesPictures } from './setup'
import { stepProviderEnv } from './step-env'
import sharp from 'sharp'
import {
  AnthropicMessagesProvider,
  anthropicCostMicro,
  anthropicRequestBody,
  claudeLabelModel
} from '@/lib/providers/anthropic'
import type { AiProviderRequest } from '@/lib/providers/contracts'

const env = (values: Record<string, string>) => values as NodeJS.ProcessEnv
const keys = {
  GEMINI_API_KEY: 'synthetic-gemini',
  ANTHROPIC_API_KEY: 'synthetic-anthropic'
}

describe('ADM-EMAIL-CATALOG-002 label model', () => {
  it('labels with Claude Haiku whenever an Anthropic key is set', () => {
    const setup = aiSetup('label', env(keys))
    expect(setup).toMatchObject({
      ready: true,
      provider: 'anthropic',
      model: claudeLabelModel
    })
    expect(aiTakesPictures('label', env(keys))).toBe(true)
  })

  it('leaves the other purposes on their own providers', () => {
    expect(aiSetup('copy', env(keys))).toMatchObject({ provider: 'gemini' })
    expect(aiSetup('review', env(keys))).toMatchObject({ provider: 'gemini' })
  })

  it('keeps Gemini labelling when chosen, without a key, or with the fake', () => {
    expect(
      aiSetup('label', env({ ...keys, AI_LABEL_PROVIDER: 'gemini' }))
    ).toMatchObject({ provider: 'gemini' })
    expect(
      aiSetup('label', env({ GEMINI_API_KEY: 'synthetic-gemini' }))
    ).toMatchObject({ provider: 'gemini' })
    expect(
      aiSetup('label', env({ ...keys, AI_DEFAULT_PROVIDER: 'fake' }))
    ).toMatchObject({ provider: 'fake' })
  })

  it('keeps the provider a caller pins for its job', () => {
    expect(
      aiSetup('label', env({ ...keys, AI_V2_PROVIDER: 'gemini' }))
    ).toMatchObject({ provider: 'gemini' })
    expect(
      aiSetup(
        'label',
        env({ ...keys, AI_V2_PROVIDER: 'openai', OPENAI_API_KEY: 'synthetic' })
      )
    ).toMatchObject({ provider: 'openai' })
  })

  it("keeps an admin's Gemini choice for a label step", () => {
    const pinned = stepProviderEnv(
      'label',
      { model: 'gemini-3.5-flash-lite' },
      env(keys)
    )
    expect(aiSetup('label', pinned)).toMatchObject({
      provider: 'gemini',
      model: 'gemini-3.5-flash-lite'
    })
  })
})

const request: AiProviderRequest = {
  model: claudeLabelModel,
  system: 'Profile the email.',
  user: '{}',
  maxOutputTokens: 2400,
  temperature: 0,
  responseKind: 'json',
  schema: { name: 'labels', definition: { type: 'object' } },
  images: [{ mediaType: 'image/jpeg', base64: 'aW1hZ2U=' }]
}

describe('Haiku requests and prices', () => {
  it('asks Haiku without thinking and at low effort, with the screenshots', () => {
    const body = JSON.parse(anthropicRequestBody(request))
    expect(body.model).toBe('claude-haiku-5-5')
    expect(body.thinking).toBeUndefined()
    expect(body.output_config).toEqual({ effort: 'low' })
    expect(body.messages[0].content.at(-1)).toMatchObject({ type: 'image' })
    expect(
      JSON.parse(anthropicRequestBody({ ...request, reasoningEffort: 'high' }))
        .output_config
    ).toEqual({ effort: 'high' })
  })

  it('sends a PDF as a document', () => {
    const body = JSON.parse(
      anthropicRequestBody({
        ...request,
        images: [{ mediaType: 'application/pdf', base64: 'JVBERg==' }]
      })
    )
    expect(body.messages[0].content.at(-1)).toMatchObject({
      type: 'document',
      source: { media_type: 'application/pdf' }
    })
  })

  it('slices a full-height email screenshot for Haiku', async () => {
    const tall = await sharp({
      create: { width: 600, height: 5000, channels: 3, background: '#ffffff' }
    })
      .jpeg()
      .toBuffer()
    const fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'msg_fixture',
          model: 'claude-haiku-5-5',
          stop_reason: 'end_turn',
          content: [{ type: 'text', text: '{}' }],
          usage: { input_tokens: 1, output_tokens: 1 }
        }),
        { status: 200 }
      )
    )
    await new AnthropicMessagesProvider({
      apiKey: 'synthetic',
      fetch
    }).generate({
      ...request,
      images: [{ mediaType: 'image/jpeg', base64: tall.toString('base64') }]
    })
    const sent = JSON.parse(fetch.mock.calls[0]![1].body)
    const pictures = sent.messages[0].content.filter(
      (block: { type: string }) => block.type === 'image'
    )
    expect(pictures).toHaveLength(4)
    for (const picture of pictures) {
      const meta = await sharp(
        Buffer.from(picture.source.data, 'base64')
      ).metadata()
      expect(meta.height).toBeLessThanOrEqual(1400)
    }
  })

  it('bills Haiku at its short and long prompt prices', () => {
    // 2,000 input and 600 output tokens: $0.0002 + $0.0003.
    expect(
      anthropicCostMicro(claudeLabelModel, {
        inputTokens: 2000,
        outputTokens: 600
      })
    ).toBe(500)
    // Over 100,000 prompt tokens every rate is five times higher.
    expect(
      anthropicCostMicro(claudeLabelModel, {
        inputTokens: 120_000,
        outputTokens: 1000
      })
    ).toBe(62_500)
  })

  it('accepts an answer from a dated snapshot of the same model', async () => {
    const fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'msg_fixture',
          model: 'claude-haiku-5-5-20261007',
          stop_reason: 'end_turn',
          content: [{ type: 'text', text: '{"summary":"ok"}' }],
          usage: { input_tokens: 2000, output_tokens: 40 }
        }),
        { status: 200 }
      )
    )
    const provider = new AnthropicMessagesProvider({
      apiKey: 'synthetic',
      fetch
    })
    await expect(provider.generate(request)).resolves.toMatchObject({
      content: { summary: 'ok' },
      inputTokens: 2000,
      outputTokens: 40
    })
    const other = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'msg_fixture',
          model: 'claude-sonnet-5-5',
          stop_reason: 'end_turn',
          content: [{ type: 'text', text: '{}' }],
          usage: { input_tokens: 1, output_tokens: 1 }
        }),
        { status: 200 }
      )
    )
    await expect(
      new AnthropicMessagesProvider({
        apiKey: 'synthetic',
        fetch: other
      }).generate(request)
    ).rejects.toMatchObject({ kind: 'invalid_output' })
  })
})
