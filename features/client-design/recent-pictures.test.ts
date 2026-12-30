// @vitest-environment node
import sharp from 'sharp'
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import {
  acceptedPictures,
  asksForPicture,
  findRepeats,
  isScene,
  lastUse,
  pictureLook,
  readRecentEmails,
  repeatIssues,
  restEmails,
  sameLook,
  type RecentEmail
} from './recent-pictures'
import type { ClientDesignDb } from './store'

const cdn = 'https://cdn.shopify.com/files/'
const asset = (id: string, source_url: string, job_id = 'old') => ({
  id,
  job_id,
  path: `tenant/${job_id}/${id}`,
  role: 'lifestyle' as const,
  source_url,
  product_id: null
})
const email = (
  subject: string,
  ...pictures: ReturnType<typeof asset>[]
): RecentEmail => ({ subject, made: '2026-12-29', pictures, scenes: [] })

/** A made-up landscape: `seed` moves its hills and its barn. */
const landscape = (seed: number, width = 800, height = 1000) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 100" preserveAspectRatio="none" width="${width}" height="${height}"><rect width="80" height="100" fill="#cfe0ee"/>${Array.from(
        { length: 14 },
        (_, i) => {
          const n = (i + 1) * (seed * 37 + 11)
          return `<rect x="${n % 70}" y="${(n * 7) % 90}" width="${8 + (n % 17)}" height="${7 + (n % 23)}" fill="hsl(${n % 360} 40% ${15 + (n % 60)}%)"/>`
        }
      ).join('')}</svg>`
    )
  )

const storage = (files: Record<string, Uint8Array>) =>
  ({
    storage: {
      from: () => ({
        download: async (path: string) =>
          files[path]
            ? { data: new Blob([new Uint8Array(files[path])]), error: null }
            : { data: null, error: { message: 'missing' } }
      })
    }
  }) as unknown as ClientDesignDb

describe('finding the same background again (IMG-REPEAT-001)', () => {
  it('knows the same photo by its address, whatever size was asked for', async () => {
    const recent = [
      email('Merry Christmas', asset('a', cdn + 'snow.jpg')),
      email('The review', asset('b', cdn + 'barn.jpg?v=1&width=600'))
    ]
    const repeats = await findRepeats(
      storage({}),
      [asset('n', cdn + 'barn.jpg?v=2', 'new')],
      recent
    )
    expect(repeats).toMatchObject([
      { emailsAgo: 2, email: { subject: 'The review' } }
    ])
    expect(lastUse(cdn + 'field.jpg', recent)).toBeNull()
  })

  it('knows a darker, smaller copy that was uploaded under a new name', async () => {
    const files = {
      'tenant/old/up1': await landscape(3).png().toBuffer(),
      'tenant/new/up2': await landscape(3, 640, 800)
        .modulate({ brightness: 0.75 })
        .jpeg({ quality: 70 })
        .toBuffer(),
      'tenant/new/up3': await landscape(8).png().toBuffer()
    }
    const repeats = await findRepeats(
      storage(files),
      [asset('up2', 'upload:2', 'new'), asset('up3', 'upload:3', 'new')],
      [email('Barn', asset('up1', 'upload:1'))]
    )
    expect(repeats.map((repeat) => repeat.asset.id)).toEqual(['up2'])
  })

  it('lets icons, dividers and plain grounds come back', async () => {
    const plain = (width: number, height: number) =>
      sharp({ create: { width, height, channels: 3, background: '#e8dfd0' } })
        .png()
        .toBuffer()
    expect(await pictureLook(await plain(800, 1000))).toBeNull()
    expect(
      await pictureLook(await landscape(3, 120, 120).png().toBuffer())
    ).toBeNull()
    const [a, b] = await Promise.all(
      [1, 2].map(async (seed) =>
        pictureLook(await landscape(seed).png().toBuffer())
      )
    )
    expect(sameLook(a!, b!)).toBe(false)
  })

  it('leaves product photos, logos and profile icons alone', () => {
    const logo = cdn + 'logo.png'
    expect(isScene(asset('a', cdn + 'barn.jpg'), [logo])).toBe(true)
    expect(isScene(asset('a', logo + '?v=3'), [logo])).toBe(false)
    expect(
      isScene({ ...asset('a', cdn + 'jar.jpg'), product_id: 'jar' }, [])
    ).toBe(false)
    expect(
      isScene(
        asset('a', 'https://gros.example/api/client-design/social-icon/x'),
        []
      )
    ).toBe(false)
  })
})

describe('what Claude is asked to do', () => {
  const barn = asset('barn', cdn + 'barn.jpg', 'new')
  const spare = (id: string) => ({
    photo_id: id,
    label: id,
    source: `${cdn}${id}.jpg`
  })
  const recent = [
    email('Last', asset('a', cdn + 'barn.jpg')),
    email('Before', asset('b', cdn + 'field.jpg'))
  ]
  const repeat = (emailsAgo: number) => [
    { asset: barn, email: recent[emailsAgo - 1]!, emailsAgo }
  ]

  it('names the rested photos to choose from', () => {
    const [issue] = repeatIssues(
      repeat(2),
      [spare('field'), spare('porch')],
      recent,
      false
    )
    expect(issue).toMatchObject({ check: 'repeated_picture', found: 'barn' })
    expect(issue!.allowed).toContain('porch')
    expect(issue!.allowed).not.toContain('field')
  })

  it('asks for a new scene when no photo is rested and one can be made', () => {
    expect(repeatIssues(repeat(2), [], recent, true)[0]!.allowed).toContain(
      'generate_background'
    )
  })

  it('lets a store with few photos take turns, and never stops the only one', () => {
    expect(repeatIssues(repeat(2), [spare('field')], recent, false)).toEqual([])
    expect(
      repeatIssues(repeat(1), [spare('field')], recent, false)[0]!.allowed
    ).toContain('field')
    expect(repeatIssues(repeat(1), [], recent, false)).toEqual([])
  })

  it('follows the owner when he asks for a picture himself', () => {
    expect(asksForPicture('Use the barn photo again please')).toBe(true)
    expect(asksForPicture('Wish everyone a happy new year')).toBe(false)
    expect(asksForPicture(undefined)).toBe(false)
  })
})

/** A small stand-in for the tables: every filter is recorded. */
function tables(rows: Record<string, unknown[]>) {
  const calls: [string, string, unknown][] = []
  const from = (table: string) => {
    const query: Record<string, unknown> = {
      then: (done: (value: unknown) => unknown) =>
        done({ data: rows[table] ?? [], error: null })
    }
    for (const name of [
      'select',
      'eq',
      'neq',
      'in',
      'is',
      'gte',
      'order',
      'limit'
    ])
      query[name] = (key: string, value: unknown) => {
        calls.push([table, `${name} ${key}`, value])
        return query
      }
    return query
  }
  return { db: { from } as unknown as ClientDesignDb, calls }
}

describe('reading the last emails', () => {
  it('keeps the newest version of the last ten emails with pictures, in the own workspace', async () => {
    const jobs = Array.from({ length: 14 }, (_, i) => ({
      id: `job${i}`,
      created_at: `2026-12-${30 - i}`
    }))
    const { db, calls } = tables({
      client_design_jobs: jobs,
      client_design_submissions: [
        // Newest version first; job1 is a text without pictures.
        {
          job_id: 'job0',
          version: 2,
          subject: 'Newest',
          asset_ids: ['p0'],
          visual_plan: [
            { role: 'hero', purpose: 'A barn with cows at dusk' },
            { role: 'product', purpose: 'The jar on wood' }
          ]
        },
        { job_id: 'job0', version: 1, subject: 'Old', asset_ids: ['x'] },
        { job_id: 'job1', version: 1, subject: null, asset_ids: null },
        ...jobs.slice(2).map(({ id }) => ({
          job_id: id,
          version: 1,
          subject: id,
          asset_ids: ['p' + id]
        }))
      ],
      client_design_assets: [
        asset('p0', cdn + 'barn.jpg', 'job0'),
        asset('x', cdn + 'dropped.jpg', 'job0')
      ]
    })
    const recent = await readRecentEmails(
      db,
      { tenant_id: 'tenant', actor_id: 'owner' },
      { id: 'mine' },
      []
    )
    expect(recent).toHaveLength(restEmails)
    expect(recent[0]).toMatchObject({
      subject: 'Newest',
      pictures: [{ id: 'p0' }],
      scenes: ['A barn with cows at dusk']
    })
    expect(recent[1]!.subject).toBe('job2')
    expect(calls).toContainEqual([
      'client_design_jobs',
      'eq tenant_id',
      'tenant'
    ])
    expect(calls).toContainEqual(['client_design_jobs', 'neq id', 'mine'])
  })

  it('knows the pictures of a version that already passed', async () => {
    const { db } = tables({
      client_design_submissions: [
        { version: 2, asset_ids: ['b'], passed: false },
        { version: 1, asset_ids: ['a'], passed: true }
      ]
    })
    expect([...(await acceptedPictures(db, { id: 'mine' }))]).toEqual(['a'])
  })
})
