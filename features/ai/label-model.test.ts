// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { aiSetup, aiTakesPictures } from './setup'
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
