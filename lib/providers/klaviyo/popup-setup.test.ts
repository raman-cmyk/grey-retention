import { afterEach, describe, expect, it, vi } from 'vitest'
import { klaviyoClient, type KlaviyoTransport } from './client'
import {
  flowIdOf,
  flowsTriggeredPath,
  popupListBody,
  popupListIdOf,
  popupListLookup,
  popupSignupListName,
  triggeredFlowsOf,
  accountSenderOf,
  welcomeFlowBody,
  welcomeFlowStatusBody
} from './popup-setup'

vi.mock('server-only', () => ({}))

const key = 'pk_' + 'a'.repeat(34)

function recording(body = '{"data":{"type":"list","id":"LstNew1"}}') {
  const sent: { method: string; url: string; body?: string }[] = []
  const transport: KlaviyoTransport = async (request) => {
    sent.push({ method: request.method, url: request.url, body: request.body })
    return { status: 201, headers: {}, body }
  }
  return { sent, transport }
}

afterEach(() => vi.unstubAllEnvs())

describe('GROS popup sign-up list (POP-AUTO-101)', () => {
  it('has one fixed name and body, and finds the list by that exact name', () => {
    expect(popupSignupListName).toBe('Popup sign-ups')
    expect(popupListBody()).toEqual({
      data: { type: 'list', attributes: { name: 'Popup sign-ups' } }
    })
    expect(decodeURIComponent(popupListLookup)).toContain(
      'filter=equals(name,"Popup sign-ups")'
    )
  })

  it('reads the id of a made or found list, and nothing that is not a list id', () => {
    expect(popupListIdOf({ data: { type: 'list', id: 'Abc_1' } })).toBe('Abc_1')
    expect(popupListIdOf({ data: [{ type: 'list', id: 'Found2' }] })).toBe(
      'Found2'
    )
    expect(popupListIdOf({ data: [] })).toBeNull()
    expect(popupListIdOf({ data: { type: 'segment', id: 'S1' } })).toBeNull()
    expect(popupListIdOf({ data: { type: 'list', id: '../x' } })).toBeNull()
    expect(popupListIdOf(null)).toBeNull()
  })

  it('sends exactly this body once writing is unlocked', async () => {
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'unlocked')
    const { sent, transport } = recording()
    const c = klaviyoClient(key, { transport })
    await c.createPopupList!()
    expect(sent.map((s) => `${s.method} ${s.url}`)).toEqual([
      'POST https://a.klaviyo.com/api/lists'
    ])
    expect(JSON.parse(sent[0]!.body!)).toEqual(popupListBody())
  })

  it('makes no list while the write lock is on', async () => {
    vi.stubEnv('KLAVIYO_WRITE_LOCK', '')
    const { sent, transport } = recording()
    const c = klaviyoClient(key, { transport })
    await expect(c.createPopupList!()).rejects.toMatchObject({
      kind: 'write_locked'
    })
    expect(sent).toEqual([])
  })

  it('still refuses any other list write through write()', async () => {
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'unlocked')
    const { sent, transport } = recording()
    const c = klaviyoClient(key, { transport })
    await expect(
      c.write('POST', '/api/lists', popupListBody(), 'lists:write')
    ).rejects.toMatchObject({ kind: 'rejected' })
    expect(sent).toEqual([])
  })
})

describe('GROS popup welcome flow (POP-AUTO-102)', () => {
  const input = {
    listId: 'LstNews',
    templateId: 'Tpl1',
    code: 'WELCOME20',
    offer: '20% off'
  }

  it('reads the flows a list triggers, skipping records of another shape', () => {
    expect(flowsTriggeredPath('LstNews')).toBe(
      '/api/lists/LstNews/flow-triggers?fields[flow]=name,status,archived,trigger_type'
    )
    expect(() => flowsTriggeredPath('../x')).toThrow()
    expect(
      triggeredFlowsOf({
        data: [
          {
            type: 'flow',
            id: 'F1',
            attributes: { name: 'Welcome', status: 'live', archived: false }
          },
          {
            type: 'flow',
            id: 'F2',
            attributes: { name: 'Old', status: 'Draft', archived: true }
          },
          { type: 'segment', id: 'S1' },
          { type: 'flow', id: 'bad/id' }
        ]
      })
    ).toEqual([
      { id: 'F1', name: 'Welcome', status: 'live', archived: false },
      { id: 'F2', name: 'Old', status: 'draft', archived: true }
    ])
    expect(triggeredFlowsOf(null)).toEqual([])
  })

  it('builds one list-triggered flow with one email, and never a flow status', () => {
    const body = welcomeFlowBody(input)
    expect(body.data.attributes.name).toBe('GROS · Popup welcome (WELCOME20)')
    expect(body.data.attributes).not.toHaveProperty('status')
    const def = body.data.attributes.definition
    expect(def.triggers).toEqual([{ type: 'list', id: 'LstNews' }])
    expect(def.actions).toHaveLength(1)
    // Klaviyo's Create Flow (2026-10-15): the email action is a draft too.
    expect(def.actions[0]).toMatchObject({
      type: 'send-email',
      links: { next: null },
      data: {
        status: 'draft',
        message: {
          template_id: 'Tpl1',
          subject_line:
            'Your {{ person|lookup:\'GROS offer\'|default:"20% off" }} is here',
          smart_sending_enabled: false
        }
      }
    })
    expect(def.actions[0]!.data.message).not.toHaveProperty('from_email')
    expect(def.entry_action_id).toBe(def.actions[0]!.temporary_id)
    expect(
      welcomeFlowBody({
        ...input,
        fromEmail: 'hello@shop.example.com',
        fromLabel: 'Sample Store'
      }).data.attributes.definition.actions[0]!.data.message
    ).toMatchObject({
      from_email: 'hello@shop.example.com',
      from_label: 'Sample Store'
    })
    expect(() =>
      welcomeFlowBody({ ...input, fromEmail: 'not an email' })
    ).toThrow()
    expect(() => welcomeFlowBody({ ...input, code: 'no spaces' })).toThrow()
    expect(() => welcomeFlowBody({ ...input, listId: '../x' })).toThrow()
    expect(() => welcomeFlowBody({ ...input, offer: '' })).toThrow()
    expect(welcomeFlowStatusBody('Flw1', 'live')).toEqual({
      data: { type: 'flow', id: 'Flw1', attributes: { status: 'live' } }
    })
    expect(welcomeFlowStatusBody('Flw1', 'draft')).toEqual({
      data: { type: 'flow', id: 'Flw1', attributes: { status: 'draft' } }
    })
    expect(() => welcomeFlowStatusBody('Flw1', 'manual' as never)).toThrow()
    expect(
      accountSenderOf({
        data: [
          {
            attributes: {
              contact_information: {
                default_sender_email: 'hello@shop.example.com',
                default_sender_name: 'Sample Store'
              }
            }
          }
        ]
      })
    ).toEqual({
      fromEmail: 'hello@shop.example.com',
      fromLabel: 'Sample Store'
    })
    expect(accountSenderOf({ data: [] })).toEqual({
      fromEmail: null,
      fromLabel: null
    })
    expect(flowIdOf({ data: { type: 'flow', id: 'Flw1' } })).toBe('Flw1')
    expect(flowIdOf({ data: { type: 'list', id: 'Flw1' } })).toBeNull()
  })

  it('sends exactly these requests once writing is unlocked', async () => {
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'unlocked')
    const { sent, transport } = recording(
      '{"data":{"type":"flow","id":"Flw1"}}'
    )
    const c = klaviyoClient(key, { transport })
    await c.createWelcomeFlow!(input)
    await c.setWelcomeFlowStatus!('Flw1', 'live')
    expect(sent.map((s) => `${s.method} ${s.url}`)).toEqual([
      'POST https://a.klaviyo.com/api/flows',
      'PATCH https://a.klaviyo.com/api/flows/Flw1'
    ])
    expect(JSON.parse(sent[0]!.body!)).toEqual(welcomeFlowBody(input))
    expect(JSON.parse(sent[1]!.body!)).toEqual(
      welcomeFlowStatusBody('Flw1', 'live')
    )
  })

  it('makes and turns on nothing while locked, and nothing with a bad id or through write()', async () => {
    vi.stubEnv('KLAVIYO_WRITE_LOCK', '')
    const { sent, transport } = recording()
    const c = klaviyoClient(key, { transport })
    await expect(c.createWelcomeFlow!(input)).rejects.toMatchObject({
      kind: 'write_locked'
    })
    await expect(c.setWelcomeFlowStatus!('Flw1', 'live')).rejects.toMatchObject(
      {
        kind: 'write_locked'
      }
    )
    vi.stubEnv('KLAVIYO_WRITE_LOCK', 'unlocked')
    await expect(
      c.setWelcomeFlowStatus!('../lists', 'live')
    ).rejects.toMatchObject({
      kind: 'rejected'
    })
    await expect(
      c.write('POST', '/api/flows', welcomeFlowBody(input), 'flows:write')
    ).rejects.toMatchObject({ kind: 'rejected' })
    await expect(
      c.write(
        'PATCH',
        '/api/flows/Flw1',
        welcomeFlowStatusBody('Flw1', 'live'),
        'flows:write'
      )
    ).rejects.toMatchObject({ kind: 'rejected' })
    expect(sent).toEqual([])
  })
})
