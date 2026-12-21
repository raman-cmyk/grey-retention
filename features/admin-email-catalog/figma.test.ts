// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { parseFigmaTarget } from './contracts'
import { emailFrames, liveFigmaReader } from './figma'

afterEach(() => vi.unstubAllEnvs())

describe('email catalog Figma intake', () => {
  it('parses file and frame links and rejects lookalike hosts and ambiguous nodes', () => {
    expect(
      parseFigmaTarget(
        'https://www.figma.com/design/abc123/Library?node-id=7-14'
      )
    ).toEqual({
      file: 'abc123',
      node: '7:14'
    })
    expect(parseFigmaTarget('https://figma.com/file/abc123/Library')).toEqual({
      file: 'abc123'
    })
    expect(
      parseFigmaTarget('https://figma.com.example.com/design/abc123')
    ).toBeNull()
    expect(
      parseFigmaTarget(
        'https://www.figma.com/design/abc123?node-id=1-2&node-id=2-3'
      )
    ).toBeNull()
    expect(parseFigmaTarget('https://www.figma.com/board/abc123')).toBeNull()
  })

  const frame = (
    id: number,
    x: number,
    children = [] as {
      id: string
      name: string
      type: string
      visible?: boolean
    }[]
  ) => ({
    id: `1:${id}`,
    name: `Email ${id}`,
    type: 'FRAME',
    absoluteBoundingBox: { x, width: 640, height: 1600 },
    children
  })

  it('discovers separate layouts within a wrapper without treating inner design blocks as emails', () => {
    const title = { id: '1:7', type: 'TEXT', name: 'Title' }
    const root = {
      ...frame(1, 0, [
        frame(2, 0, [title]),
        frame(3, 700),
        { ...frame(4, 1400), visible: false }
      ]),
      absoluteBoundingBox: { x: 0, width: 2100, height: 2000 }
    }
    expect(emailFrames(root, false).map((f) => f.id)).toEqual(['1:2', '1:3'])
    expect(emailFrames(root, true)).toEqual([{ id: '1:1', title: 'Email 1' }])
  })

  it('requests frame exports in one call and respects Figma’s rate limit', async () => {
    vi.stubEnv('FIGMA_EMAIL_LIBRARY_TOKEN', 'fixture-token')
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          images: {
            '1:2':
              'https://figma-alpha-api.s3.us-west-2.amazonaws.com/fixture.png',
            '1:3': null
          }
        })
      )
      .mockResolvedValueOnce(
        new Response(null, { status: 429, headers: { 'Retry-After': '240' } })
      )
    const reader = liveFigmaReader(fetcher)
    await expect(
      reader.render('abc123', ['1:2', '1:3'])
    ).resolves.toMatchObject({ '1:3': null })
    const [url, options] = fetcher.mock.calls[0]!
    expect(String(url)).toContain('/v1/images/abc123?')
    expect(new URL(String(url)).searchParams.get('ids')).toBe('1:2,1:3')
    expect(options?.headers).toEqual({ 'X-Figma-Token': 'fixture-token' })
    await expect(reader.discover({ file: 'abc123' })).rejects.toMatchObject({
      code: 'figma_rate_limited',
      seconds: 240
    })
  })
})
