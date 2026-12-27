// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { photoReader, reviveBatch, revivePhotoChecks } from './photo-reader'

const db = (rpc: (...args: unknown[]) => unknown) => ({ rpc: vi.fn(rpc) })

describe('revivePhotoChecks (ONB-202)', () => {
  afterEach(() => vi.restoreAllMocks())

  it('asks once, bounded, for the reasons this reader version fixed', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {})
    const client = db(async () => ({ data: 12, error: null }))
    expect(await revivePhotoChecks(client)).toBe(12)
    expect(client.rpc.mock.calls).toEqual([
      [
        'revive_photo_checks',
        {
          reader: photoReader.version,
          codes: photoReader.fixed,
          max_rows: reviveBatch
        }
      ]
    ])
    // What the database accepts (`revive_photo_checks`).
    expect(photoReader.version).toBeGreaterThanOrEqual(2)
    expect(photoReader.fixed).toContain('unsupported_image')
    expect(reviveBatch).toBeLessThanOrEqual(1000)
  })

  it('logs a refusal or a crash and gives none, never throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(
      await revivePhotoChecks(
        db(async () => ({ data: null, error: { code: '42883' } }))
      )
    ).toBe(0)
    expect(String(warn.mock.calls[0]![0])).toContain('42883')
    expect(
      await revivePhotoChecks(
        db(async () => {
          throw new Error('down')
        })
      )
    ).toBe(0)
    expect(warn).toHaveBeenCalledTimes(2)
    // An answer that is no count.
    expect(
      await revivePhotoChecks(db(async () => ({ data: null, error: null })))
    ).toBe(0)
  })
})
