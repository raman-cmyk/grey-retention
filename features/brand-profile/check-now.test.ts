// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { checkBrandNow } from './check-now'

type Db = Parameters<typeof checkBrandNow>[0]
const db = {} as Db
const ok = async () => ({ ok: true as const })
const no = (code: string) => async () => ({ ok: false as const, code })

describe('checkBrandNow', () => {
  it('starts every source and says when the news shows', async () => {
    const starts = [vi.fn(ok), vi.fn(ok), vi.fn(no('connect_klaviyo'))]
    const answer = await checkBrandNow(db, 't1', starts)
    expect(answer.message).toMatch(/about 15 minutes/)
    for (const s of starts) expect(s).toHaveBeenCalledWith(db, 't1')
  })

  it('refuses anyone but the owner', async () => {
    expect(await checkBrandNow(db, 't1', [ok, no('access_denied')])).toEqual({
      error: 'Only the workspace owner can check the brand again.'
    })
  })

  it('asks for a website and Klaviyo when there is nothing to read', async () => {
    expect(
      await checkBrandNow(db, 't1', [no('no_website'), no('connect_klaviyo')])
    ).toEqual({ error: 'Add your website and connect Klaviyo first.' })
  })

  it('says so when no read could start, also when a start throws', async () => {
    const answer = await checkBrandNow(db, 't1', [
      no('unavailable'),
      async () => {
        throw new Error('down')
      }
    ])
    expect(answer.error).toMatch(/could not start/)
  })
})
