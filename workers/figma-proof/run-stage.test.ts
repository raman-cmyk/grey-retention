// @vitest-environment node
import { it, expect, describe } from 'vitest'
import { mkdtemp, writeFile, readFile, rm, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runStage } from './run-stage.mjs'
describe('durable operator proof execution', () => {
  it('preserves unknown writes and blocks retries after process failure', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'figma-proof-')),
      request = {
        tool: 'create_new_file',
        args: {
          planKey: 'fixture',
          fileName: 'GROS MCP proof',
          editorType: 'design'
        }
      },
      binding = { planKey: 'fixture' }
    try {
      await expect(
        runStage(dir, 'create', request, binding, async () => {
          throw new Error('timeout')
        })
      ).rejects.toThrow('timeout')
      expect(
        JSON.parse(await readFile(join(dir, 'create.intent.json'), 'utf8'))
      ).toMatchObject({ tool: 'create_new_file' })
      await expect(
        runStage(dir, 'create', request, binding, async () => {
          throw new Error('must not execute')
        })
      ).rejects.toThrow('stage_requires_reconciliation')
      await expect(access(join(dir, 'stage.lock'))).rejects.toThrow()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
  it('keeps a provider receipt for domain validation before releasing the mutation guard', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'figma-proof-')),
      request = { tool: 'whoami', args: {} }
    try {
      const result = await runStage(dir, 'identity', request, {}, async () => {
        await writeFile(
          join(dir, 'response.json'),
          JSON.stringify({ content: [{ type: 'text', text: '{"whoami":{}}' }] })
        )
        return { subtype: 'success', costUsd: 0, result: 'done' }
      })
      expect(result.execution.costUsd).toBe(0)
      expect(
        JSON.parse(await readFile(join(dir, 'identity.receipt.json'), 'utf8'))
          .stage
      ).toBe('identity')
      await expect(
        access(join(dir, 'identity.intent.json'))
      ).resolves.toBeUndefined()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
