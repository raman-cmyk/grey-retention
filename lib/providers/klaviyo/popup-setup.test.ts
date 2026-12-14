import { afterEach, describe, expect, it, vi } from 'vitest'
import { klaviyoClient, type KlaviyoTransport } from './client'
import {
  popupListBody,
  popupListIdOf,
  popupListLookup,
  popupSignupListName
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
