// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { assertDraftAudience } from './draft-audience'
import type { KlaviyoClient } from './client'
function fixture() {
  return {
    data: {
      type: 'campaign',
      id: 'C01',
      relationships: {
        'campaign-audiences': { data: [{ id: 'A01' }] },
        'campaign-messages': { data: [{ id: 'M01' }] }
      }
    },
    included: [
      {
        type: 'campaign-audience',
        id: 'A01',
        attributes: {
          definition: { included: ['Engaged90'], excluded: [] as string[] }
        }
      }
    ]
  }
}
const client = (body: unknown) =>
  ({ get: vi.fn().mockResolvedValue(body) }) as unknown as KlaviyoClient
describe('fresh provider audience binding', () => {
  it('accepts exactly the saved audience on the same campaign/message', async () => {
    await expect(
      assertDraftAudience(client(fixture()), 'C01', 'M01', 'Engaged90')
    ).resolves.toBeUndefined()
  })
  it('does not treat unchanged subject/HTML as proof of unchanged recipients', async () => {
    const b = fixture()
    b.included[0]!.attributes.definition.included = ['AllSubscribers']
    await expect(
      assertDraftAudience(client(b), 'C01', 'M01', 'Engaged90')
    ).rejects.toThrow('audience')
  })
  it('rejects extra included recipient groups', async () => {
    const b = fixture()
    b.included[0]!.attributes.definition.included.push('AllSubscribers')
    await expect(
      assertDraftAudience(client(b), 'C01', 'M01', 'Engaged90')
    ).rejects.toThrow()
  })
  it('rejects multiple campaign audiences', async () => {
    const b = fixture()
    b.data.relationships['campaign-audiences'].data.push({ id: 'Other' })
    await expect(
      assertDraftAudience(client(b), 'C01', 'M01', 'Engaged90')
    ).rejects.toThrow()
  })
  it('rejects missing included relationship details', async () => {
    const b = fixture()
    b.included = []
    await expect(
      assertDraftAudience(client(b), 'C01', 'M01', 'Engaged90')
    ).rejects.toThrow()
  })
  it('rejects foreign campaign and message identities', async () => {
    for (const key of ['campaign', 'message']) {
      const b = fixture()
      if (key === 'campaign') b.data.id = 'Other'
      else b.data.relationships['campaign-messages'].data[0]!.id = 'Other'
      await expect(
        assertDraftAudience(client(b), 'C01', 'M01', 'Engaged90')
      ).rejects.toThrow()
    }
  })
  it('allows additional exclusions that only narrow the verified audience', async () => {
    const b = fixture()
    b.included[0]!.attributes.definition.excluded = ['ExcludeGroup']
    await expect(
      assertDraftAudience(client(b), 'C01', 'M01', 'Engaged90')
    ).resolves.toBeUndefined()
  })
})

it('refuses to schedule a reused base audience if its campaign exclusion disappeared', async () => {
  await expect(
    assertDraftAudience(client(fixture()), 'C01', 'M01', 'Engaged90', [
      'RecentBuyers'
    ])
  ).rejects.toThrow('audience')
  const b = fixture()
  b.included[0]!.attributes.definition.excluded = ['RecentBuyers']
  await expect(
    assertDraftAudience(client(b), 'C01', 'M01', 'Engaged90', ['RecentBuyers'])
  ).resolves.toBeUndefined()
})
