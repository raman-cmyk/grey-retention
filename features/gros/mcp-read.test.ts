// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { executeMcpRead } from './mcp-connection'
import type { KlaviyoMcpClient } from '@/lib/providers/klaviyo/mcp'
describe('schema-based account reads', () => {
  it('uses the tool actual ID field and asks for the complete flow definition when supported', async () => {
    const call = vi.fn(async () => ({
      data: { id: 'FLOW123', attributes: { definition: { actions: [] } } }
    }))
    const client = {
      tools: async () => [
        {
          name: 'get_flow',
          inputSchema: { properties: { id: {}, additional_fields_flow: {} } }
        }
      ],
      call
    } as unknown as KlaviyoMcpClient
    await executeMcpRead(client, {
      name: 'flow_detail',
      id: 'FLOW123',
      question: null
    })
    expect(call).toHaveBeenCalledWith('get_flow', {
      id: 'FLOW123',
      additional_fields_flow: ['definition']
    })
  })
  it('does not dispatch a missing metered tool, allowing the native reader to be chosen safely', async () => {
    const call = vi.fn(),
      client = { tools: async () => [], call } as unknown as KlaviyoMcpClient
    expect(
      await executeMcpRead(client, {
        name: 'analytics',
        id: null,
        question: 'Current CLV'
      })
    ).toBeNull()
    expect(call).not.toHaveBeenCalled()
  })
})
