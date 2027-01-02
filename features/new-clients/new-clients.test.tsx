import { Blob as NodeBlob } from 'node:buffer'
import { deflateRawSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { rpc, serviceRpc, storage, context } = vi.hoisted(() => ({
  rpc: vi.fn(),
  serviceRpc: vi.fn(),
  storage: { list: vi.fn(), upload: vi.fn(), download: vi.fn() },
  context: vi.fn()
}))
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: async () => ({ kind: 'admin' }),
  resolveRequestContext: () => context()
}))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ rpc })
}))
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => ({
    rpc: serviceRpc,
    storage: { from: () => storage }
  })
}))

import { POST } from '@/app/api/website-messages/route'
import { GET } from '@/app/api/v1/claude-skill/route'
import { uploadSkill } from './actions'
import { NewClientsScreen } from './admin-screen'
import { readZip, skillZipProblem } from './skill-zip'

beforeEach(() => {
  for (const f of [rpc, serviceRpc, context, ...Object.values(storage)])
    f.mockReset()
})
afterEach(cleanup)

/** A small zip, as any zip program writes it. */
function zip(files: Record<string, string>, stored = false) {
  const locals: Buffer[] = []
  const list: Buffer[] = []
  let at = 0
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text)
    const data = stored ? raw : deflateRawSync(raw)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(name.length, 26)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(stored ? 0 : 8, 10)
    entry.writeUInt32LE(data.length, 20)
    entry.writeUInt32LE(raw.length, 24)
    entry.writeUInt16LE(name.length, 28)
    entry.writeUInt32LE(at, 42)
    locals.push(local, Buffer.from(name), data)
    list.push(entry, Buffer.from(name))
    at += 30 + name.length + data.length
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...locals, ...list, end])
}
const hash = (s: string) => createHash('sha256').update(s).digest('hex')

describe('the website’s forms', () => {
  const send = (values: Record<string, string>, headers = {}) =>
    POST(
      new Request('https://gros.example/api/website-messages', {
        method: 'POST',
        body: new URLSearchParams(values),
        headers
      })
    )
  const demo = {
    kind: 'demo',
    name: 'Sam',
    email: 'Sam@Cedar.example',
    website: 'cedar.example',
    best_time: 'morning',
    time_zone: 'Europe/Paris',
    message: ''
  }

  it('saves a demo request and says so', async () => {
    serviceRpc.mockResolvedValue({ data: true, error: null })
    const answer = await send(demo, { 'sec-fetch-site': 'same-origin' })
    expect(answer.status).toBe(200)
    expect(serviceRpc).toHaveBeenCalledWith('save_website_message', {
      message_kind: 'demo',
      sender_name: 'Sam',
      sender_email: 'sam@cedar.example',
      store_website: 'cedar.example',
      message_text: undefined,
      good_time: 'morning',
      zone: 'Europe/Paris',
      sender: expect.stringMatching(/^[0-9a-f]{64}$/)
    })
  })

  it('never says a message was saved when it was not', async () => {
    serviceRpc.mockResolvedValue({ data: false, error: null })
    expect((await send(demo)).status).toBe(429)
    serviceRpc.mockResolvedValue({ data: null, error: { code: '08006' } })
    expect((await send(demo)).status).toBe(503)
  })

  it('saves nothing that is incomplete, a robot’s or from another site', async () => {
    expect((await send({ ...demo, email: 'sam' })).status).toBe(400)
    expect((await send({ ...demo, kind: 'contact' })).status).toBe(400)
    expect((await send({ ...demo, message: 'x'.repeat(70_000) })).status).toBe(
      400
    )
    expect((await send({ ...demo, gros_extra: '1' })).status).toBe(200)
    expect((await send(demo, { 'sec-fetch-site': 'cross-site' })).status).toBe(
      403
    )
    expect(serviceRpc).not.toHaveBeenCalled()
  })
})

describe('the design skill', () => {
  const files = {
    'steal-email-design/SKILL.md': 'the skill',
    'steal-email-design/references/prompt-pack-v9.md': 'the pack '.repeat(50)
  }
  const expected = {
    entry_sha256: hash('the skill'),
    prompt_pack_sha256: hash('the pack '.repeat(50))
  }

  it('opens packed and plain zips', () => {
    for (const stored of [true, false])
      expect(
        readZip(zip(files, stored), Object.keys(files))
          ?.get('steal-email-design/SKILL.md')
          ?.toString()
      ).toBe('the skill')
    expect(skillZipProblem(zip(files), expected)).toBeNull()
  })

  it('refuses what a client’s Claude could not use', () => {
    expect(skillZipProblem(Buffer.from('not a zip'), expected)).toMatch(
      /not a zip/
    )
    expect(skillZipProblem(zip({ 'SKILL.md': 'x' }), expected)).toMatch(
      /one folder named steal-email-design/
    )
    expect(skillZipProblem(zip(files))).toMatch(/another version/)
  })

  it('stores nothing that is the wrong version', async () => {
    const form = new FormData()
    form.set('skill', new File([new Uint8Array(zip(files))], 'skill.zip'))
    expect((await uploadSkill({}, form)).error).toMatch(/another version/)
    expect(rpc).not.toHaveBeenCalled()
    expect(storage.upload).not.toHaveBeenCalled()
  })

  it('is handed to store owners only', async () => {
    storage.download.mockResolvedValue({ data: new NodeBlob(['zip']) })
    context.mockResolvedValue(null)
    expect((await GET()).status).toBe(401)
    context.mockResolvedValue({ kind: 'client', tenantRole: 'staff' })
    expect((await GET()).status).toBe(403)
    expect(storage.download).not.toHaveBeenCalled()
    context.mockResolvedValue({ kind: 'client', tenantRole: 'owner' })
    const answer = await GET()
    expect(answer.status).toBe(200)
    expect(answer.headers.get('content-disposition')).toContain(
      'steal-email-design.zip'
    )
    storage.download.mockResolvedValue({ data: null })
    expect((await GET()).status).toBe(404)
  })
})

it('shows the admin who wrote, and keeps the upload to super admins', () => {
  const message = {
    id: '00000000-0000-4000-8000-000000000001',
    kind: 'demo' as const,
    name: 'Sam',
    email: 'sam@cedar.example',
    website: 'cedar.example',
    message: 'Hi',
    bestTime: 'morning',
    timeZone: 'Europe/Paris',
    createdAt: '2026-12-31T10:00:00Z',
    doneAt: null
  }
  render(
    <NewClientsScreen
      stores={[]}
      inbox={{ open: 1, messages: [message] }}
      skillSince={null}
      isSuper={false}
    />
  )
  const table = within(
    screen.getByRole('table', { name: 'Messages from the website' })
  )
  expect(table.getByText('sam@cedar.example · cedar.example')).toBeVisible()
  expect(table.getByText(/Morning, Europe\/Paris/)).toBeVisible()
  expect(table.getByRole('link', { name: 'Write back' })).toHaveAttribute(
    'href',
    'mailto:sam@cedar.example'
  )
  expect(table.getByRole('button', { name: 'Mark answered' })).toBeVisible()
  expect(screen.queryByText('Upload the skill')).toBeNull()
})
