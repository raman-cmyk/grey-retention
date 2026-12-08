// @vitest-environment node
import { renderToString } from 'react-dom/server'
import { describe, it, expect } from 'vitest'
import { ReferenceCampaignModal } from './campaign-modal'
describe('campaign modal server rendering', () => {
  it('can reopen a saved campaign route without accessing browser globals or starting a job during server rendering', () => {
    expect(
      renderToString(
        <ReferenceCampaignModal
          campaignId="00000000-0000-4000-8000-000000000001"
          onClose={() => {}}
        />
      )
    ).toBe('')
  })
})
