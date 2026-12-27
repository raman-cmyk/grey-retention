import { expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { ownReferenceCampaign, type CampaignDb } from './campaign-store'

const tenant = 'bea58105-bfa1-43f1-ab2c-959d9d9ceed0'
const owner = '49dd3d77-289d-4c46-a74a-be1fd8f1aa38'
const row = (checkpoint: object) => ({
  id: '3ed0768a-70cc-48bd-b076-1324cefebece',
  tenant_id: tenant,
  actor_id: owner,
  reference_id: 'ca404d7f-7ab3-4f2e-9159-97ad07b98654',
  revision: 1,
  timezone: 'UTC',
  state: 'generating',
  progress: 'Waiting for your Claude design task',
  error: null,
  draft: null,
  edits: null,
  checkpoint,
  send_at: null,
  image_path: null,
  phone_path: null,
  source_path: null,
  lease_token: null,
  lease_until: null
})
const db = (data: object) => {
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => ({ data, error: null })
  }
  return { from: () => query } as unknown as CampaignDb
}
const open = (checkpoint: object) =>
  ownReferenceCampaign(db(row(checkpoint)), tenant, owner, row({}).id)

it('opens the owner’s own campaign', async () => {
  await expect(
    open({ referenceEngine: 'client_claude' })
  ).resolves.toMatchObject({ state: 'generating' })
})

it('never opens an email of a flow as a campaign (FLOW-102)', async () => {
  // The editor, its copy tools and "Use this draft" all start here. An
  // email of a flow is checked for the reader's product and lives on Flows.
  await expect(
    open({
      referenceEngine: 'client_claude',
      journeyFlow: { flow: 'f', kind: 'cart', position: 1, of: 2, waitHours: 1 }
    })
  ).rejects.toThrow('This campaign is unavailable in this workspace.')
})
