// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { cloneV2Config, enforceCloneV2Plan } from './clone-v2'
import {
  blueprint,
  section,
  text
} from '@/features/email/design-engine/fixtures'
import { imageDigest } from './clone-quality'
const tenant = '11111111-1111-4111-8111-111111111111',
  other = '22222222-2222-4222-8222-222222222222'
const config = {
  enabled: true,
  categories: { tenantId: tenant, categories: [], approval: null },
  references: {}
}
describe('default-off clone_v2 rollout', () => {
  it('does not parse configuration while off', () =>
    expect(cloneV2Config(tenant, { CLONE_V2_CONFIG_JSON: 'bad' })).toBeNull())
  it('does not enable other tenants', () =>
    expect(
      cloneV2Config(other, {
        CLONE_V2: 'true',
        CLONE_V2_CONFIG_JSON: JSON.stringify({ [tenant]: config })
      })
    ).toBeNull())
  it('selects Claude only for the workspace that opted in', () => {
    const env = {
      CLONE_V2: 'true',
      CLONE_V2_CONFIG_JSON: JSON.stringify({
        [tenant]: { ...config, designProvider: 'anthropic' },
        [other]: {
          ...config,
          categories: { ...config.categories, tenantId: other }
        }
      })
    }
    expect(cloneV2Config(tenant, env)?.designProvider).toBe('anthropic')
    expect(cloneV2Config(other, env)?.designProvider).toBeUndefined()
  })
  it('does not enable a disabled entry', () =>
    expect(
      cloneV2Config(tenant, {
        CLONE_V2: 'true',
        CLONE_V2_CONFIG_JSON: JSON.stringify({
          [tenant]: { ...config, enabled: false }
        })
      })
    ).toBeNull())
  it('blocks malformed active configuration', () =>
    expect(() =>
      cloneV2Config(tenant, { CLONE_V2: 'true', CLONE_V2_CONFIG_JSON: 'bad' })
    ).toThrow('invalid'))
  it('blocks cross-tenant maps', () =>
    expect(() =>
      cloneV2Config(tenant, {
        CLONE_V2: 'true',
        CLONE_V2_CONFIG_JSON: JSON.stringify({
          [tenant]: {
            ...config,
            categories: { ...config.categories, tenantId: other }
          }
        })
      })
    ).toThrow('mismatch'))
  it('requires the evidence record to bind the real source digest', () => {
    const original = Buffer.from('source'),
      hash = imageDigest(original)
    expect(() =>
      enforceCloneV2Plan(
        {
          tenantId: tenant,
          original,
          document: blueprint({ sections: [section({ items: [text()] })] }),
          archive: {
            tenantId: tenant,
            name: 'Sample',
            assets: [],
            knowledge: { catalog: [] }
          },
          rules: {}
        },
        {
          CLONE_V2: 'true',
          CLONE_V2_CONFIG_JSON: JSON.stringify({
            [tenant]: {
              ...config,
              references: {
                [hash]: {
                  referenceDigest: 'b'.repeat(64),
                  sections: [
                    { sectionId: 's1', category: null, offerRequired: false }
                  ],
                  productRepeatLimits: {},
                  imageRepeatLimits: {},
                  complete: true
                }
              }
            }
          })
        }
      )
    ).toThrow('source evidence mismatch')
  })
})
