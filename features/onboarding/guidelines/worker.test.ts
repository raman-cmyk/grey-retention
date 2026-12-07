// @vitest-environment node
import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { ProviderFault } from '@/features/integrations/failures'
import type { AiRun, Ask } from '@/features/intelligence/passes'
import { readGuidelines } from './worker'

const tenant = '11111111-1111-4111-8111-111111111111'
const pdf = (pages: number, salt = '') =>
  new Uint8Array(
    Buffer.from(
      `%PDF-1.7\n1 0 obj\n<< /Type /Pages /Kids [] /Count ${pages} >>\nendobj\n%${salt}\n%%EOF`,
      'latin1'
    )
  )
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const row = (id: string, bytes: Uint8Array, over: object = {}) => ({
  id,
  name: `${id}.pdf`,
  path: `${tenant}/${id}.pdf`,
  sha256: sha(bytes),
  bytes: bytes.length,
  pages: 2,
  ...over
})
const job = { id: 'job-1', tenant_id: tenant, lease_token: 'lease-1' } as never

function db(files: object[], saveError: { code: string } | null = null) {
  const rpc = vi.fn(async () => ({ data: {}, error: saveError }))
  const limit = vi.fn(async () => ({ data: files, error: null }))
  const eq = vi.fn(() => ({ order: () => ({ limit }) }))
  const from = vi.fn(() => ({ select: () => ({ eq }) }))
  return { db: { from, rpc } as never, rpc, eq, from }
}
const gemini = (statement: string): AiRun => ({
  ok: true,
  content: { findings: [{ topic: 'tone', statement, confidence: 0.9 }] },
  provider: 'gemini',
  model: 'gemini-2.5-flash'
})

describe('one guidelines read (BDI-004b)', () => {
  it('reads every file of the workspace and saves the findings with the file they came from', async () => {
    const a = pdf(2, 'a')
    const b = pdf(3, 'b')
    const { db: client, rpc, eq, from } = db([row('a', a), row('b', b)])
    const ask = vi
      .fn()
      .mockResolvedValueOnce(gemini('Write like a friend.'))
      .mockResolvedValueOnce(gemini('Never shout.')) as unknown as Ask
    const download = vi.fn(async (path: string) =>
      path.endsWith('a.pdf') ? a : b
    )
    const run = await readGuidelines(client, job, { ask, download })
    expect(run).toEqual({ state: 'ready', files: 2, findings: 2 })
    expect(from).toHaveBeenCalledWith('brand_guideline_files')
    expect(eq).toHaveBeenCalledWith('tenant_id', tenant)
    // The pages are counted again from the bytes, never taken from the row.
    expect(vi.mocked(ask).mock.calls[1]![1]).toMatchObject({ pages: 3 })
    expect(rpc).toHaveBeenCalledWith('record_guideline_findings', {
      job: 'job-1',
      lease: 'lease-1',
      findings: [
        {
          topic: 'tone',
          statement: 'Write like a friend.',
          evidence: { ref: 'guidelines:a' },
          confidence: 0.9,
          model: 'gemini-2.5-flash'
        },
        {
          topic: 'tone',
          statement: 'Never shout.',
          evidence: { ref: 'guidelines:b' },
          confidence: 0.9,
          model: 'gemini-2.5-flash'
        }
      ],
      files: ['a', 'b'],
      summary: { state: 'ready' }
    })
  })

  it('replaces the findings with nothing when no file is left', async () => {
    const { db: client, rpc } = db([])
    const run = await readGuidelines(client, job, {
      ask: null,
      download: vi.fn()
    })
    expect(run).toEqual({ state: 'none', files: 0, findings: 0 })
    expect(rpc).toHaveBeenCalledWith(
      'record_guideline_findings',
      expect.objectContaining({
        findings: [],
        files: [],
        summary: { state: 'none' }
      })
    )
  })

  it('reads nothing without a real model, and says so', async () => {
    const { db: client, rpc } = db([row('a', pdf(2))])
    const download = vi.fn()
    const run = await readGuidelines(client, job, { ask: null, download })
    expect(run).toEqual({
      state: 'skipped',
      reason: 'no_model',
      files: 0,
      findings: 0
    })
    expect(download).not.toHaveBeenCalled()
    expect(rpc).toHaveBeenCalledWith(
      'record_guideline_findings',
      expect.objectContaining({
        files: [],
        summary: { state: 'skipped', reason: 'no_model' }
      })
    )
  })

  it('never sends the model a file that changed, is too long, is missing or is outside the workspace folder', async () => {
    const good = pdf(2, 'good')
    const long = pdf(21, 'long')
    const files = [
      row('changed', pdf(2, 'x'), { sha256: 'f'.repeat(64) }),
      row('long', long),
      row('gone', pdf(2, 'gone')),
      row('other', good, { path: 'another-tenant/other.pdf' })
    ]
    const { db: client } = db(files)
    const ask = vi.fn() as unknown as Ask
    const download = vi.fn(async (path: string) => {
      if (path.endsWith('gone.pdf')) throw new Error('storage down')
      return path.endsWith('long.pdf') ? long : pdf(2, 'x')
    })
    const run = await readGuidelines(client, job, { ask, download })
    expect(run).toEqual({
      state: 'skipped',
      reason: 'file_unreadable',
      files: 0,
      findings: 0
    })
    expect(ask).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalledWith('another-tenant/other.pdf')
  })

  it('keeps what the other files said when one file gets no usable answer', async () => {
    const a = pdf(2, 'a')
    const b = pdf(2, 'b')
    const { db: client, rpc } = db([row('a', a), row('b', b)])
    const ask = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, code: 'refused' })
      .mockResolvedValueOnce(gemini('Never shout.')) as unknown as Ask
    const run = await readGuidelines(client, job, {
      ask,
      download: async (path) => (path.endsWith('a.pdf') ? a : b)
    })
    expect(run).toEqual({ state: 'ready', files: 1, findings: 1 })
    expect(rpc).toHaveBeenCalledWith(
      'record_guideline_findings',
      expect.objectContaining({ files: ['b'], summary: { state: 'ready' } })
    )
  })

  it('stops for another try when time runs out or the save is refused', async () => {
    const a = pdf(2, 'a')
    const first = db([row('a', a)])
    await expect(
      readGuidelines(first.db, job, {
        ask: vi.fn() as unknown as Ask,
        download: async () => a,
        timeLeft: () => false
      })
    ).rejects.toBeInstanceOf(ProviderFault)
    expect(first.rpc).not.toHaveBeenCalled()
    const second = db([row('a', a)], { code: 'PT409' })
    await expect(
      readGuidelines(second.db, job, {
        ask: vi.fn(async () => gemini('Never shout.')) as unknown as Ask,
        download: async () => a
      })
    ).rejects.toEqual({ code: 'PT409' })
  })
})
