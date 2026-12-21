// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { captureCurrentFlow } from './clone-harness.mjs'
const tenant = '11111111-1111-4111-8111-111111111111',
  reference = '22222222-2222-4222-8222-222222222222'
const dirs: string[] = []
afterEach(async () => {
  await Promise.all(
    dirs.splice(0).map((d) => rm(d, { recursive: true, force: true }))
  )
})
async function folder() {
  const d = await mkdtemp(join(tmpdir(), 'clone-capture-'))
  dirs.push(d)
  return d
}
const reply = (data: unknown) =>
  new Response(JSON.stringify(data), { status: 200 })
const me = {
  ok: true,
  data: { kind: 'client', tenantRole: 'owner', tenantId: tenant }
}
describe('current-flow fixture capture', () => {
  it('refuses a session for another tenant before creating a draft', async () => {
    const fetcher = vi.fn(async () =>
      reply({ ...me, data: { ...me.data, tenantId: 'other' } })
    )
    await expect(
      captureCurrentFlow(
        { tenantId: tenant, referenceId: reference },
        await folder(),
        {
          appUrl: 'https://gros.example',
          cookie: 'private-cookie',
          db: {},
          fetcher
        }
      )
    ).rejects.toThrow('another workspace')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
  it('does not replay an unknown draft-creation call', async () => {
    const directory = await folder()
    await writeFile(
      join(directory, 'capture-intent.json'),
      JSON.stringify({
        referenceId: reference,
        tenantId: tenant,
        request: 'saved',
        dispatchStarted: true,
        campaignId: null
      })
    )
    const fetcher = vi.fn(async () => reply(me))
    await expect(
      captureCurrentFlow(
        { tenantId: tenant, referenceId: reference },
        directory,
        {
          appUrl: 'https://gros.example',
          cookie: 'private-cookie',
          db: {},
          fetcher
        }
      )
    ).rejects.toThrow('outcome unknown')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
  it('captures a terminal job without scheduling, spending changes or credential persistence', async () => {
    const directory = await folder(),
      calls: string[] = []
    const fetcher = vi.fn(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        if (String(url).includes('/me?')) return reply(me)
        const body = JSON.parse(String(init?.body))
        calls.push(body.op)
        return reply({ campaign: { id: 'campaign' } })
      }
    )
    const q = {
      select: () => q,
      eq: () => q,
      order: () => q,
      limit: () => q,
      maybeSingle: async () => ({
        data: { id: 'job', state: 'unknown', request: {}, result: null },
        error: null
      })
    }
    const result = await captureCurrentFlow(
      { tenantId: tenant, referenceId: reference },
      directory,
      {
        appUrl: 'https://gros.example',
        cookie: 'private-cookie',
        db: { from: () => q },
        fetcher
      }
    )
    expect(calls).toEqual(['start'])
    expect(result.capture.costMicro).toBeNull()
    expect(result.capture.billingComplete).toBe(false)
    expect(
      await readFile(join(directory, 'capture-intent.json'), 'utf8')
    ).not.toContain('private-cookie')
    expect(await readFile(join(directory, 'job.json'), 'utf8')).toContain(
      'unknown'
    )
  })
})
