// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { promptBase, resolvePrompt } from './resolve'

const reference = {
  key: 'copywriter-fixed',
  version: 'v2',
  context: 'Exactly three sections. Only approved products.'
}
const edit = {
  n: 4,
  codeVersion: 'v2',
  instructions: 'Use a clear ecommerce angle grounded in customer intent.',
  purpose: 'copy' as const
}

describe('versioned editable base with retained runtime context', () => {
  it('uses the exact saved instructions and keeps the generated constraints', async () => {
    const read = vi.fn(async () => edit)
    expect(await resolvePrompt(reference, 'Original base.', read)).toEqual({
      instructions: `${edit.instructions}\n${reference.context}`,
      version: 'v2~e4',
      purpose: 'copy'
    })
    expect(read).toHaveBeenCalledWith('copywriter-fixed')
  })
  it('keeps code defaults when there is no edit, old code, or a failed read', async () => {
    for (const read of [
      undefined,
      async () => null,
      async () => ({ ...edit, codeVersion: 'v1' }),
      async () => {
        throw Error('offline')
      }
    ]) {
      expect(await resolvePrompt(reference, 'Original base.', read)).toEqual({
        instructions: `Original base.\n${reference.context}`,
        version: 'v2',
        purpose: null
      })
    }
  })
  it('extracts only the known generated context, without changing text elsewhere', () => {
    expect(
      promptBase({ system: `Base.\n${reference.context}`, prompt: reference })
    ).toBe('Base.')
    expect(
      promptBase({ system: 'Base without this context.', prompt: reference })
    ).toBe('Base without this context.')
  })
})
