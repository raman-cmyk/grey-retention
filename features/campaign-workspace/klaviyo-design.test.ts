// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import { readKlaviyoDesign, withoutTags } from './klaviyo-design'

const variation = (channel = 'email') => ({
  data: [
    {
      type: 'campaign-variation',
      id: 'V1',
      attributes: {
        definition: {
          details: {
            channel,
            subject: 'Hi',
            preview_text: null,
            template_id: 'T1'
          }
        }
      }
    }
  ]
})
const template = (html: string) => ({
  data: {
    type: 'template',
    id: 'T1',
    attributes: { editor_type: 'CODE', html, text: null, updated: null }
  }
})
const client = (get: (path: string) => unknown) =>
  ({
    get: vi.fn(async (path: string) => get(path))
  }) as unknown as KlaviyoClient
const down = (kind: KlaviyoError['kind'], status?: number) =>
  new KlaviyoError(kind, { endpoint: '/api/templates/', status })

describe('withoutTags', () => {
  it('leaves no Klaviyo tag for the owner to read', () => {
    const html = withoutTags(
      `<p>Hi {{ first_name|default:'friend' }}</p>{% if person.vip %}<b>VIP</b>{% else %}<b>All</b>{% endif %}<p>{{ event.x }}</p>{% unsubscribe 'Leave' %}`
    )
    expect(html).toContain('Hi friend')
    expect(html).toContain('VIP')
    expect(html).not.toContain('All')
    expect(html).toContain('Leave')
    expect(html).not.toMatch(/\{[{%]/)
  })
  it('keeps what a fallback says as words, never as code', () => {
    expect(withoutTags(`{{ x|default:'<img src=1>' }}`)).toBe(
      '&lt;img src=1&gt;'
    )
  })
})

describe('readKlaviyoDesign', () => {
  it('gives the sent email with its pictures and no scripts or links', async () => {
    const design = await readKlaviyoDesign(
      client((path) =>
        path.startsWith('/api/templates/')
          ? template(
              '<a href="https://shop.test"><img src="https://cdn.test/a.png"></a><script>x()</script>'
            )
          : variation()
      ),
      'M1'
    )
    expect(design.state).toBe('ready')
    const html = design.state === 'ready' ? design.html : ''
    expect(html).toContain('https://cdn.test/a.png')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('shop.test')
  })
  it.each([
    [down('rejected', 404), { state: 'none' }],
    [down('missing_scope'), { state: 'failed', reason: 'no_access' }],
    [down('bad_key'), { state: 'failed', reason: 'no_access' }],
    [down('rate_limited'), { state: 'failed', reason: 'busy' }],
    [down('unavailable'), { state: 'failed', reason: 'unavailable' }]
  ])('says what went wrong: %s', async (error, expected) => {
    const read = client((path) => {
      if (path.startsWith('/api/templates/')) throw error
      return variation()
    })
    expect(await readKlaviyoDesign(read, 'M1')).toEqual(expected)
  })
  it('has nothing to show for a message that is not an email', async () => {
    const read = client(() => variation('sms'))
    expect(await readKlaviyoDesign(read, 'M1')).toEqual({ state: 'none' })
  })
})
