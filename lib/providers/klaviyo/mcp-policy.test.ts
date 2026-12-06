import { describe, expect, it } from 'vitest'
import {
  checkDraftStep,
  mcpArguments,
  resolveDraftReferences,
  type DraftStep
} from './mcp-policy'
const step = (
  args: unknown,
  tool: DraftStep['tool'] = 'create_flow'
): DraftStep => ({
  tool,
  label: 'New draft',
  argumentsJson: JSON.stringify(args)
})
describe('reviewed draft authority', () => {
  it('allows new draft work and only backward references to returned IDs', () => {
    expect(
      checkDraftStep(
        step({
          name: 'New flow',
          definition: { actions: [{ status: 'draft' }] }
        })
      )
    ).toMatchObject({ name: 'New flow' })
    expect(
      resolveDraftReferences({ a: '$created.0.id', b: ['$created.1.id'] }, [
        'NEWtemplate',
        'NEWsegment'
      ])
    ).toEqual({ a: 'NEWtemplate', b: ['NEWsegment'] })
    expect(() => resolveDraftReferences('$created.2.id', ['one'])).toThrow(
      'earlier'
    )
    expect(() =>
      resolveDraftReferences('$created.0.id', ['https://wrong.example'])
    ).toThrow('earlier')
  })
  it('refuses live changes, existing update targets and hidden scheduling fields', () => {
    for (const args of [
      { id: 'existing' },
      { template_id: 'existing' },
      { data: { id: 'existing' } },
      { definition: { actions: [{ status: 'live' }] } },
      { data: { send_options: {} } }
    ])
      expect(() => checkDraftStep(step(args))).toThrow()
    expect(() =>
      checkDraftStep({
        ...step({}),
        tool: 'send_campaign' as DraftStep['tool']
      })
    ).toThrow()
    expect(() => mcpArguments('{"constructor":{}}')).toThrow('Unsupported')
    expect(() => mcpArguments('[]')).toThrow('object')
  })
  it('requires a real inclusion audience and a separate ANDed eligibility group for new segments', () => {
    expect(() =>
      checkDraftStep(step({ name: 'Missing audience' }, 'create_campaign'))
    ).toThrow('explicit audience')
    expect(
      checkDraftStep(
        step(
          {
            name: 'Explicit audience',
            audiences: { included: ['SEG123'], excluded: [] }
          },
          'create_campaign'
        )
      )
    ).toBeTruthy()
    const consent = {
      type: 'profile-marketing-consent',
      consent: { channel: 'email', can_receive_marketing: true }
    }
    expect(
      checkDraftStep(
        step(
          {
            name: 'Eligible',
            definition: { condition_groups: [{ conditions: [consent] }] }
          },
          'create_or_update_segment'
        )
      )
    ).toBeTruthy()
    expect(() =>
      checkDraftStep(
        step(
          {
            name: 'Wide',
            definition: {
              condition_groups: [
                { conditions: [consent, { type: 'profile-metric' }] }
              ]
            }
          },
          'create_or_update_segment'
        )
      )
    ).toThrow('separate AND')
  })
})
