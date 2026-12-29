import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
vi.mock('server-only', () => ({}))
import { InMemoryMemoryStore } from '@/features/agents/memory'
import { InMemoryRunLog } from '@/features/agents/runtime'
import type { ImageFetcher } from '@/lib/providers/image-fetch'
import {
  generateContent,
  keepPhotoWhileChecking,
  prefillPhoto,
  type BrandInputs
} from './brand-values'
import { buildPopup } from './build'
import { readPhotoChecks } from './data'
import { bestPopupPhoto } from './photo-pick'
import { ChatPhotoPicker } from './chat-photo-picker'
import { compileTemplate, suggestSchema } from './compile'
import { parseContent } from './content'
import type { PopupEditorView } from './page-model'
import {
  cleanPhoto,
  photoCheckAgent,
  photoFocus,
  pickPopupPhoto,
  samplePhotoCheck,
  samplesAllowed,
  type PhotoCheck
} from './photo-check'
import {
  modelChecker,
  photoChecker,
  photoWaitFor,
  pictureFor,
  runPhotoChecks,
  smallerPictureUrl
} from './photo-check-worker'
import { nineCardCss, nineCardHtml } from './samples/nine-card'

// POP-FIX-105: popups never use photos with text on them. Fake vision
// results only: no model, network or database is used here.

afterEach(cleanup)
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
})

const check = (over: Partial<PhotoCheck> = {}): PhotoCheck => ({
  hasText: false,
  textCoverage: 0,
  type: 'lifestyle',
  hasBadgesOrArrows: false,
  hasWatermark: false,
  focalX: 0.5,
  focalY: 0.5,
  ...over
})
const infographic = check({
  hasText: true,
  textCoverage: 0.35,
  type: 'infographic',
  hasBadgesOrArrows: true
})

const template = (() => {
  const first = compileTemplate({ html: nineCardHtml, css: nineCardCss })
  return compileTemplate({
    html: nineCardHtml,
    css: nineCardCss,
    schema: suggestSchema(first.compiled)
  }).compiled
})()

const store = (photos: BrandInputs['photos']): BrandInputs => ({
  brandName: 'Sample Store',
  domain: 'store.example.com',
  logo: null,
  colors: [],
  fonts: [],
  photos,
  codes: [],
  maxDiscountPercent: null,
  lists: []
})

describe('choosing the popup photo', () => {
  it('skips a text-heavy infographic even when it is listed first as lifestyle', () => {
    const picked = pickPopupPhoto([
      {
        url: 'https://cdn.example.com/infographic.jpg',
        kind: 'lifestyle',
        check: infographic
      },
      {
        url: 'https://cdn.example.com/walk.jpg',
        kind: 'lifestyle',
        check: check({ type: 'lifestyle' })
      }
    ])
    expect(picked?.url).toBe('https://cdn.example.com/walk.jpg')
  })

  it('prefers a clean lifestyle photo over a clean product photo', () => {
    expect(
      pickPopupPhoto([
        {
          url: 'https://cdn.example.com/shirt.jpg',
          kind: 'product',
          check: check({ type: 'product' })
        },
        {
          url: 'https://cdn.example.com/walk.jpg',
          kind: 'product',
          check: check({ type: 'lifestyle' })
        }
      ])?.url
    ).toBe('https://cdn.example.com/walk.jpg')
  })

  it('falls back to a clean product photo, never to a badge, watermark, logo or unchecked photo', () => {
    const photos = [
      { url: 'https://cdn.example.com/a.jpg', kind: 'lifestyle' as const },
      {
        url: 'https://cdn.example.com/b.jpg',
        kind: 'lifestyle' as const,
        check: check({ hasWatermark: true })
      },
      {
        url: 'https://cdn.example.com/c.jpg',
        kind: 'lifestyle' as const,
        check: check({ type: 'logo' })
      },
      {
        url: 'https://cdn.example.com/d.jpg',
        kind: 'product' as const,
        check: check({ type: 'product', textCoverage: 0.01 })
      }
    ]
    expect(pickPopupPhoto(photos)?.url).toBe('https://cdn.example.com/d.jpg')
    expect(pickPopupPhoto(photos.slice(0, 3))).toBeNull()
    expect(cleanPhoto(check({ hasBadgesOrArrows: true }))).toBe(false)
    expect(cleanPhoto(check({ textCoverage: 0.05 }))).toBe(false)
  })

  it('uses the clean lifestyle photo in a new popup and crops around its subject', () => {
    const { content, missing } = generateContent(
      template,
      store([
        {
          url: 'https://cdn.example.com/infographic.jpg',
          kind: 'lifestyle',
          check: infographic
        },
        {
          url: 'https://cdn.example.com/walk.jpg',
          kind: 'lifestyle',
          check: check({ focalX: 0.3, focalY: 0.25 })
        }
      ])
    )
    expect(content.values.image).toBe('https://cdn.example.com/walk.jpg')
    expect(content.imageFocus).toEqual({
      url: 'https://cdn.example.com/walk.jpg',
      x: 30,
      y: 25
    })
    expect(missing.map((m) => m.field)).not.toContain('image')
    const { styles } = buildPopup(template, parseContent(content).content, {
      brandName: 'Sample Store',
      mode: 'live'
    })
    expect(styles).toContain('object-position: 30% 25%')
  })

  it('shows no picture and asks for a photo when every photo has text', () => {
    const { content, missing } = generateContent(
      template,
      store([
        {
          url: 'https://cdn.example.com/infographic.jpg',
          kind: 'lifestyle',
          check: infographic
        },
        { url: 'https://cdn.example.com/unchecked.jpg', kind: 'product' }
      ])
    )
    expect(content.values.image).toBe('')
    expect(content.imageFocus).toBeUndefined()
    expect(missing).toContainEqual(
      expect.objectContaining({
        field: 'image',
        fix: { label: 'Add a photo', href: '/brand' }
      })
    )
  })

  it('never applies a focus to a different picture', () => {
    const content = parseContent({
      values: { image: 'https://cdn.example.com/other.jpg' },
      imageFocus: { url: 'https://cdn.example.com/walk.jpg', x: 30, y: 25 }
    }).content
    const { styles } = buildPopup(template, content, {
      brandName: 'Sample Store',
      mode: 'live'
    })
    expect(styles).not.toContain('object-position')
    expect(
      parseContent({ imageFocus: { url: 'javascript:x', x: 1, y: 1 } }).content
        .imageFocus
    ).toBeUndefined()
  })
})

describe('the sample rule (no vision model)', () => {
  it('treats files named for words, badges or logos as text and keeps the rest', () => {
    expect(
      samplePhotoCheck({
        url: 'https://cdn.example.com/files/Benefits-Infographic.png',
        kind: 'lifestyle'
      })
    ).toMatchObject({ hasText: true, type: 'infographic' })
    expect(
      samplePhotoCheck({
        url: 'https://cdn.example.com/files/hero.jpg',
        kind: 'product',
        alt: 'Brand logo'
      })
    ).toMatchObject({ hasText: true, type: 'logo' })
    expect(
      samplePhotoCheck({
        url: 'https://cdn.example.com/files/walk.jpg',
        kind: 'lifestyle',
        alt: 'Walking the dog'
      })
    ).toEqual(check({ type: 'lifestyle' }))
    expect(photoFocus(check({ focalX: 0.333, focalY: 1.2 }))).toEqual({
      x: 33,
      y: 100
    })
  })
})

describe('the photo check worker', () => {
  type Call = { fn: string; args?: Record<string, unknown> }
  /** A queue of due photos the fake database hands out on each claim. */
  const fakeDb = (due: unknown[]) => {
    const calls: Call[] = []
    const queue = [...due]
    const db = {
      rpc: async (fn: string, args?: Record<string, unknown>) => {
        calls.push({ fn, args })
        return fn === 'claim_photo_checks'
          ? {
              data: queue.splice(0, Number(args?.max_rows ?? 1)),
              error: null
            }
          : { data: null, error: null }
      }
    }
    return { db, calls }
  }
  const row = (url: string) => ({
    tenant_id: '00000000-0000-4000-8000-000000000101',
    url,
    lease_token: '00000000-0000-4000-8000-00000000aaaa',
    attempts: 1
  })
  const far = () => Date.now() + 60_000

  it('PHOTO-TAG-002: with time left, gives older checks their design details, and never uses a try on a budget wait', async () => {
    const calls: Call[] = []
    const details = [
      row('https://cdn.example.com/old.jpg'),
      {
        ...row('https://cdn.example.com/capped.jpg'),
        tenant_id: '00000000-0000-4000-8000-000000000102'
      }
    ]
    const db = {
      rpc: async (fn: string, args?: Record<string, unknown>) => {
        calls.push({ fn, args })
        if (fn === 'claim_photo_checks') return { data: [], error: null }
        if (fn === 'claim_photo_details')
          return {
            data: details.splice(0, Number(args?.max_rows ?? 1)),
            error: null
          }
        return { data: null, error: null }
      }
    }
    const look = {
      ...check(),
      kind: 'packshot' as const,
      people: false,
      plainBackground: true,
      cropSafe: true,
      about: 'A jar on white',
      width: 800,
      height: 800
    }
    const run = await runPhotoChecks(db as never, {
      deadline: far(),
      concurrency: 1,
      details: true,
      checker: {
        mode: 'model',
        check: async ({ url }) =>
          url.endsWith('old.jpg')
            ? { ok: true, check: look, by: 'model', model: 'test-model' }
            : {
                ok: false,
                code: 'ai_cap_reached',
                wait: { scope: 'tenant', delaySeconds: 3600 }
              }
      }
    })
    expect(run).toEqual({
      checked: 0,
      failed: 0,
      deferred: 1,
      mode: 'model',
      detailed: 1
    })
    const finish = calls.find((c) => c.fn === 'finish_photo_detail')!
    expect(finish.args).toMatchObject({
      address: 'https://cdn.example.com/old.jpg',
      result: {
        kind: 'packshot',
        cropSafe: true,
        width: 800,
        checkedBy: 'model'
      }
    })
    expect(calls.find((c) => c.fn === 'end_photo_detail')!.args).toMatchObject({
      address: 'https://cdn.example.com/capped.jpg',
      used: false
    })
  })

  it('stores each claimed check once and gives back a failed try', async () => {
    const { db, calls } = fakeDb([
      row('https://cdn.example.com/walk.jpg'),
      row('https://cdn.example.com/broken.jpg')
    ])
    const run = await runPhotoChecks(db as never, {
      deadline: far(),
      concurrency: 1,
      checker: {
        mode: 'model',
        check: async ({ url }) =>
          url.endsWith('walk.jpg')
            ? { ok: true, check: check(), by: 'model', model: 'test-model' }
            : { ok: false, code: 'fetch_broken' }
      }
    })
    expect(run).toEqual({ checked: 1, failed: 1, deferred: 0, mode: 'model' })
    expect(calls.map((c) => c.fn)).toEqual([
      'claim_photo_checks',
      'finish_photo_check',
      'claim_photo_checks',
      'fail_photo_check',
      'claim_photo_checks'
    ])
    expect(calls[1]!.args).toMatchObject({
      address: 'https://cdn.example.com/walk.jpg',
      lease: '00000000-0000-4000-8000-00000000aaaa',
      result: { hasText: false, checkedBy: 'model', model: 'test-model' }
    })
    expect(calls[3]!.args).toMatchObject({ code: 'fetch_broken' })
  })

  it('claims only photos it starts at once, and only while a whole check fits', async () => {
    const { db, calls } = fakeDb(
      ['a', 'b', 'c', 'd', 'e'].map((x) =>
        row(`https://cdn.example.com/${x}.jpg`)
      )
    )
    let clock = 0
    let started = 0
    const run = await runPhotoChecks(db as never, {
      now: () => clock,
      deadline: 250,
      worstMs: 100,
      concurrency: 2,
      checker: {
        mode: 'sample',
        check: async () => {
          started++
          clock += 60
          return { ok: true, check: check(), by: 'sample' }
        }
      }
    })
    const claims = calls.filter((c) => c.fn === 'claim_photo_checks')
    // Each claim asks for no more than the free slots, never the whole batch.
    expect(claims.every((c) => Number(c.args!.max_rows) <= 2)).toBe(true)
    // Every claimed photo was started and finished: none waits for its lease.
    const claimed = claims.reduce((n, c) => n + Number(c.args!.max_rows), 0)
    expect(started).toBe(claimed)
    expect(run).toEqual({
      checked: claimed,
      failed: 0,
      deferred: 0,
      mode: 'sample'
    })
    // Nothing is claimed once a whole check no longer fits before the deadline.
    expect(claimed).toBeLessThan(5)
  })

  it('runs several checks side by side', async () => {
    const { db } = fakeDb(
      ['a', 'b', 'c', 'd'].map((x) => row(`https://cdn.example.com/${x}.jpg`))
    )
    let inFlight = 0,
      most = 0
    await runPhotoChecks(db as never, {
      deadline: far(),
      concurrency: 4,
      checker: {
        mode: 'model',
        check: async () => {
          most = Math.max(most, ++inFlight)
          await new Promise((r) => setTimeout(r, 5))
          inFlight--
          return { ok: true, check: check(), by: 'model' }
        }
      }
    })
    expect(most).toBe(4)
  })

  it('stops after one wave when asked to', async () => {
    const { db, calls } = fakeDb(
      ['a', 'b', 'c', 'd', 'e', 'f'].map((x) =>
        row(`https://cdn.example.com/${x}.jpg`)
      )
    )
    const run = await runPhotoChecks(db as never, {
      deadline: far(),
      concurrency: 4,
      maxPhotos: 4,
      checker: {
        mode: 'model',
        check: async () => ({ ok: true, check: check(), by: 'model' })
      }
    })
    expect(run).toEqual({ checked: 4, failed: 0, deferred: 0, mode: 'model' })
    expect(calls.filter((c) => c.fn === 'claim_photo_checks')).toHaveLength(1)
  })

  it('checks nothing in production without a vision model', async () => {
    const { db, calls } = fakeDb([row('https://cdn.example.com/a.jpg')])
    expect(
      photoChecker(
        db as never,
        {
          NODE_ENV: 'production'
        } as unknown as NodeJS.ProcessEnv
      )
    ).toBeNull()
    expect(
      await runPhotoChecks(db as never, { deadline: far(), checker: null })
    ).toEqual({ state: 'skipped', reason: 'no_vision_model' })
    expect(calls).toEqual([])
  })

  it('uses the sample rule only on fake providers outside production', () => {
    const noDb = { rpc: vi.fn(), from: vi.fn() } as never
    const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv
    expect(
      photoChecker(noDb, env({ AI_DEFAULT_PROVIDER: 'fake', NODE_ENV: 'test' }))
        ?.mode
    ).toBe('sample')
    expect(photoChecker(noDb, env({ NODE_ENV: 'test' }))?.mode).toBe('sample')
    // Production never runs the sample rule, whatever the AI setting.
    expect(
      photoChecker(
        noDb,
        env({ AI_DEFAULT_PROVIDER: 'fake', NODE_ENV: 'production' })
      )
    ).toBeNull()
    expect(
      photoChecker(
        noDb,
        env({
          AI_DEFAULT_PROVIDER: 'fake',
          NODE_ENV: 'test',
          VERCEL_ENV: 'production'
        })
      )
    ).toBeNull()
    expect(
      photoChecker(
        noDb,
        env({ NODE_ENV: 'production', GEMINI_API_KEY: 'test-key' })
      )?.mode
    ).toBe('model')
    // The second provider cannot see pictures: no check, no sample either.
    expect(
      photoChecker(
        noDb,
        env({
          NODE_ENV: 'production',
          AI_V2_PROVIDER: 'openai',
          OPENAI_API_KEY: 'test-key'
        })
      )
    ).toBeNull()
  })

  it('gives a claim back without a try when the AI budget is spent, and skips that workspace for the run', async () => {
    const other = '00000000-0000-4000-8000-000000000102'
    const { db, calls } = fakeDb([
      row('https://cdn.example.com/a.jpg'),
      { ...row('https://cdn.example.com/b.jpg'), tenant_id: other },
      row('https://cdn.example.com/c.jpg')
    ])
    const run = await runPhotoChecks(db as never, {
      deadline: far(),
      concurrency: 1,
      checker: {
        mode: 'model',
        check: async ({ tenantId }) =>
          tenantId === other
            ? { ok: true, check: check(), by: 'model' }
            : {
                ok: false,
                code: 'ai_cap_reached',
                wait: { scope: 'tenant', delaySeconds: 3600 }
              }
      }
    })
    expect(run).toEqual({ checked: 1, failed: 0, deferred: 2, mode: 'model' })
    expect(calls.some((c) => c.fn === 'fail_photo_check')).toBe(false)
    const releases = calls.filter((c) => c.fn === 'release_photo_check')
    expect(releases[0]!.args).toMatchObject({
      address: 'https://cdn.example.com/a.jpg',
      delay_seconds: 3600,
      code: 'ai_cap_reached'
    })
    // After the first refusal, claims leave that workspace out.
    const claims = calls.filter((c) => c.fn === 'claim_photo_checks')
    expect(claims[0]!.args).toMatchObject({
      skip_tenants: [],
      recheck_samples: true
    })
    expect(claims[1]!.args).toMatchObject({
      skip_tenants: ['00000000-0000-4000-8000-000000000101']
    })
  })

  it('stops claiming for everyone when the model is rate limited or down', async () => {
    const { db, calls } = fakeDb(
      ['a', 'b', 'c'].map((x) => row(`https://cdn.example.com/${x}.jpg`))
    )
    const run = await runPhotoChecks(db as never, {
      deadline: far(),
      concurrency: 1,
      checker: {
        mode: 'model',
        check: async () => ({
          ok: false,
          code: 'ai_rate_limited',
          wait: { scope: 'all', delaySeconds: 600 }
        })
      }
    })
    expect(run).toEqual({ checked: 0, failed: 0, deferred: 1, mode: 'model' })
    expect(calls.map((c) => c.fn)).toEqual([
      'claim_photo_checks',
      'release_photo_check'
    ])
  })

  it("tells outages and spent budgets apart from a photo's own failure", () => {
    expect(photoWaitFor({ code: 'cap_reached' })).toEqual({
      scope: 'tenant',
      delaySeconds: 3600
    })
    expect(
      photoWaitFor({ code: 'rate_limited', retryAfterSeconds: 900 })
    ).toEqual({ scope: 'all', delaySeconds: 900 })
    expect(photoWaitFor({ code: 'rate_limited' })).toEqual({
      scope: 'all',
      delaySeconds: 300
    })
    expect(photoWaitFor({ code: 'unavailable' })).toEqual({
      scope: 'all',
      delaySeconds: 300
    })
    expect(photoWaitFor({ code: 'ledger_unavailable' })?.scope).toBe('all')
    for (const code of ['invalid_output', 'timeout', 'rejected_request'])
      expect(photoWaitFor({ code })).toBeNull()
  })

  it('passes a spent budget from the model call back as a wait, not a failed photo', async () => {
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])
    const checker = modelChecker({
      fetcher: { fetch: async () => ({ ok: true, bytes: jpeg }) },
      memory: new InMemoryMemoryStore(),
      log: new InMemoryRunLog(),
      ai: async () => ({ ok: false, code: 'cap_reached' })
    })
    expect(
      await checker({
        tenantId: '00000000-0000-4000-8000-000000000101',
        url: 'https://cdn.example.com/p.jpg'
      })
    ).toEqual({
      ok: false,
      code: 'ai_cap_reached',
      wait: { scope: 'tenant', delaySeconds: 3600 }
    })
  })

  it('never counts sample answers in production', () => {
    const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv
    expect(samplesAllowed(env({ NODE_ENV: 'test' }))).toBe(true)
    expect(samplesAllowed(env({ NODE_ENV: 'production' }))).toBe(false)
    expect(
      samplesAllowed(env({ NODE_ENV: 'development', VERCEL_ENV: 'production' }))
    ).toBe(false)
  })

  it('asks image CDNs that resize on request for a smaller copy', () => {
    expect(
      smallerPictureUrl('https://cdn.shopify.com/s/files/1/walk.jpg?v=3')
    ).toBe('https://cdn.shopify.com/s/files/1/walk.jpg?v=3&width=768')
    expect(
      smallerPictureUrl('https://store.example.com/cdn/shop/files/walk.jpg')
    ).toBe('https://store.example.com/cdn/shop/files/walk.jpg?width=768')
    expect(
      smallerPictureUrl('https://cdn.shopify.com/s/files/1/walk.jpg?width=400')
    ).toBe('https://cdn.shopify.com/s/files/1/walk.jpg?width=400')
    expect(smallerPictureUrl('https://cdn.example.com/walk.jpg')).toBe(
      'https://cdn.example.com/walk.jpg'
    )
  })

  it('falls back to the original picture when the smaller copy fails', async () => {
    const asked: string[] = []
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])
    const picture = await pictureFor(
      {
        fetch: async (url) => {
          asked.push(url)
          return url.includes('width=')
            ? { ok: false, failure: 'broken' }
            : { ok: true, bytes: jpeg }
        }
      },
      'https://cdn.shopify.com/s/files/1/walk.jpg'
    )
    expect(asked).toEqual([
      'https://cdn.shopify.com/s/files/1/walk.jpg?width=768',
      'https://cdn.shopify.com/s/files/1/walk.jpg'
    ])
    expect(picture).toMatchObject({ mediaType: 'image/jpeg' })
  })

  it('converts a Shopify AVIF to a vision-compatible raster', async () => {
    const avif = await sharp({
      create: { width: 60, height: 40, channels: 3, background: '#805036' }
    })
      .avif()
      .toBuffer()
    const picture = await pictureFor(
      { fetch: async () => ({ ok: true, bytes: avif }) },
      'https://cdn.shopify.com/s/files/1/packshot.png',
      { width: 30 }
    )
    expect(picture).toMatchObject({ mediaType: 'image/webp' })
    if ('failure' in picture) throw new Error(picture.failure)
    expect(
      await sharp(Buffer.from(picture.base64, 'base64')).metadata()
    ).toMatchObject({
      format: 'webp',
      width: 30,
      height: 20
    })
  })

  it('reads an AVIF under the general HEIF label and a GIF, and refuses the rest cleanly (ONB-202)', async () => {
    const source = sharp({
      create: { width: 60, height: 40, channels: 3, background: '#805036' }
    })
    const avif = await source.clone().avif().toBuffer()
    // The same file, saying another brand first (byte 8 to 12).
    const branded = (major: string) => {
      const bytes = Buffer.from(avif)
      bytes.write(major, 8, 'latin1')
      return bytes
    }
    const read = (bytes: Uint8Array) =>
      pictureFor(
        { fetch: async () => ({ ok: true, bytes }) },
        'https://cdn.example.com/p.jpg',
        { width: 30 }
      )
    for (const bytes of [
      branded('mif1'),
      branded('msf1'),
      await source.clone().gif().toBuffer()
    ]) {
      const picture = await read(bytes)
      if ('failure' in picture) throw new Error(picture.failure)
      expect(picture.mediaType).toBe('image/webp')
      expect(
        await sharp(Buffer.from(picture.base64, 'base64')).metadata()
      ).toMatchObject({ format: 'webp', width: 30, height: 20 })
    }
    // A HEIC photo: the HEIF label without a picture sharp can decode.
    const heic = Buffer.alloc(64)
    heic.writeUInt32BE(24, 0)
    heic.write('ftypheic', 4, 'latin1')
    heic.write('mif1heic', 16, 'latin1')
    for (const bytes of [
      heic,
      branded('avis'),
      avif.subarray(0, 40),
      Buffer.from('ftyp'),
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')
    ])
      expect(await read(bytes)).toEqual({ failure: 'unsupported_image' })
  })

  it('sends the picture to the vision agent on the cheapest tier and keeps its answer', async () => {
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])
    const fetcher: ImageFetcher = {
      fetch: async () => ({ ok: true, bytes: jpeg })
    }
    // PHOTO-TAG-002: one look also answers the email designer's questions.
    const answer = {
      ...check({ type: 'product', focalX: 0.2 }),
      kind: 'packshot',
      people: false,
      plainBackground: true,
      cropSafe: false,
      about: 'A jar on a white background'
    }
    const seen: { purpose?: string; images?: number } = {}
    const checker = modelChecker({
      fetcher,
      memory: new InMemoryMemoryStore(),
      log: new InMemoryRunLog(),
      ai: async (call) => {
        seen.purpose = call.purpose
        seen.images = call.request.images?.length ?? 0
        return {
          ok: true,
          content: answer,
          provider: 'gemini',
          model: 'gemini-test-lite',
          costMicro: 1,
          inputTokens: 10,
          outputTokens: 10,
          settled: true
        }
      }
    })
    const result = await checker({
      tenantId: '00000000-0000-4000-8000-000000000101',
      url: 'https://cdn.example.com/p.jpg'
    })
    expect(seen).toEqual({ purpose: photoCheckAgent.purpose, images: 1 })
    expect(photoCheckAgent.purpose).toBe('label')
    expect(result).toEqual({
      ok: true,
      check: answer,
      by: 'model',
      model: 'gemini-test-lite'
    })
  })

  it('refuses pictures it cannot read before any model call', async () => {
    const ai = vi.fn()
    const checker = modelChecker({
      fetcher: { fetch: async () => ({ ok: false, failure: 'too_large' }) },
      memory: new InMemoryMemoryStore(),
      log: new InMemoryRunLog(),
      ai
    })
    expect(
      await checker({
        tenantId: '00000000-0000-4000-8000-000000000101',
        url: 'https://cdn.example.com/huge.jpg'
      })
    ).toEqual({ ok: false, code: 'fetch_too_large' })
    expect(ai).not.toHaveBeenCalled()
  })
})

describe('while photos are still being checked', () => {
  const clean = {
    url: 'https://cdn.example.com/walk.jpg',
    kind: 'lifestyle' as const,
    check: check({ focalX: 0.3, focalY: 0.2 })
  }

  it('POP-IMG-101: uses a safe unchecked photo meanwhile, shown whole, never an unchecked website product picture', () => {
    const { content } = generateContent(template, {
      ...store([
        {
          url: 'https://cdn.example.com/a.jpg',
          kind: 'lifestyle',
          source: 'site'
        }
      ]),
      photosChecking: 1
    })
    expect(content.values.image).toBe('https://cdn.example.com/a.jpg')
    expect(content.imageUnchecked).toEqual({
      url: 'https://cdn.example.com/a.jpg'
    })
    expect(content.imageFocus).toBeUndefined()
    const none = generateContent(template, {
      ...store([
        {
          url: 'https://cdn.example.com/p.jpg',
          kind: 'product',
          source: 'site'
        }
      ]),
      photosChecking: 1
    })
    expect(none.content.values.image).toBeFalsy()
    expect(none.missing.find((m) => m.field === 'image')).toMatchObject({
      label: 'A photo with no words on it'
    })
  })

  it('fills a popup made without a photo once a clean photo is checked', () => {
    const made = generateContent(template, {
      ...store([{ url: clean.url, kind: 'lifestyle' }]),
      photosChecking: 1
    }).content
    expect(made.values.image).toBeFalsy()
    const later = prefillPhoto(made, [clean])
    expect(later.values.image).toBe(clean.url)
    expect(later.sources.image).toBe('photo_library')
    expect(later.imageFocus).toEqual({ url: clean.url, x: 30, y: 20 })
    // Never a photo with words, and never over the owner's own choice.
    expect(prefillPhoto(made, [{ ...clean, check: infographic }])).toBe(made)
    const removed = {
      ...made,
      sources: { ...made.sources, image: 'owner' as const }
    }
    expect(prefillPhoto(removed, [clean])).toBe(removed)
    const kept = {
      ...made,
      values: { ...made.values, image: 'https://cdn.example.com/own.jpg' }
    }
    expect(prefillPhoto(kept, [clean])).toBe(kept)
  })

  it('keeps the current picture on a brand-style reset until the checks are done', () => {
    const current = generateContent(template, store([clean])).content
    const fresh = generateContent(template, {
      ...store([{ url: clean.url, kind: 'lifestyle' }]),
      photosChecking: 3
    }).content
    const kept = keepPhotoWhileChecking(current, fresh, {
      photos: [{ url: clean.url, kind: 'lifestyle' }],
      photosChecking: 3
    })
    expect(kept.values.image).toBe(clean.url)
    expect(kept.imageFocus).toEqual(current.imageFocus)
    // Checks done: a reset never keeps a picture without a clean check.
    expect(
      keepPhotoWhileChecking(current, fresh, { photos: [], photosChecking: 0 })
        .values.image
    ).toBeFalsy()
    // A picture whose check found words is dropped even while others wait.
    expect(
      keepPhotoWhileChecking(current, fresh, {
        photos: [{ ...clean, check: infographic }],
        photosChecking: 3
      }).values.image
    ).toBeFalsy()
  })
})

describe('reading the checks', () => {
  const done = (url: string, by: 'model' | 'sample') => ({
    url,
    status: 'done',
    attempts: 1,
    checked_by: by,
    has_text: false,
    text_coverage: 0,
    photo_type: 'lifestyle',
    has_badges_or_arrows: false,
    has_watermark: false,
    focal_x: 0.5,
    focal_y: 0.5
  })
  const rows = [
    done('https://cdn.example.com/model.jpg', 'model'),
    done('https://cdn.example.com/sample.jpg', 'sample'),
    { url: 'https://cdn.example.com/wait.jpg', status: 'pending', attempts: 0 },
    { url: 'https://cdn.example.com/gone.jpg', status: 'failed', attempts: 4 }
  ]
  const asked: string[][] = []
  const db = {
    from: () => ({
      select: () => ({
        eq: () => ({
          in: async (_: string, urls: string[]) => {
            asked.push(urls)
            return {
              data: rows.filter((r) => urls.includes(r.url)),
              error: null
            }
          }
        })
      })
    })
  }
  afterEach(() => vi.unstubAllEnvs())

  it('reads only the library addresses and never uses a sample answer in production', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const urls = rows.map((r) => r.url)
    const read = await readPhotoChecks(db as never, 'tenant', urls)
    expect(asked.at(-1)).toEqual(urls)
    expect([...read.done.keys()]).toEqual(['https://cdn.example.com/model.jpg'])
    // The sample answer and the pending photo still wait; out of tries does not.
    expect(read.waiting).toBe(2)
  })

  it('uses sample answers outside production', async () => {
    vi.stubEnv('NODE_ENV', 'test')
    vi.stubEnv('VERCEL_ENV', '')
    const read = await readPhotoChecks(
      db as never,
      'tenant',
      rows.map((r) => r.url)
    )
    expect(read.done.size).toBe(2)
    expect(read.waiting).toBe(1)
  })
})

describe('reading the checks as a member (POP-PHOTO-304)', () => {
  // Real answers for one store: a label in her hand, and a scene without one.
  const row = (n: string, extra: Record<string, unknown>) => ({
    url: `https://cdn.example.com/${n}.png`,
    status: 'done',
    attempts: 1,
    checked_by: 'model',
    photo_type: 'lifestyle',
    has_badges_or_arrows: false,
    has_watermark: false,
    plain_background: false,
    crop_safe: false,
    width: 768,
    height: 768,
    focal_x: '0.580',
    focal_y: '0.430',
    ...extra
  })
  const jar = row('jar', {
    kind: 'model',
    people: true,
    has_text: true,
    text_coverage: '0.020',
    promotional: []
  })
  const honeycomb = row('honeycomb', {
    kind: 'lifestyle',
    people: false,
    has_text: false,
    text_coverage: '0.000',
    promotional: []
  })
  let columns = ''
  const db = {
    from: () => ({
      select: (c: string) => {
        columns = c
        return {
          eq: () => ({
            in: async () => ({ data: [honeycomb, jar], error: null })
          })
        }
      }
    })
  }

  it('picks the person holding the product', async () => {
    const read = await readPhotoChecks(db as never, 'tenant', [
      honeycomb.url,
      jar.url
    ])
    const best = bestPopupPhoto(
      [honeycomb, jar].map((r) => ({
        url: r.url,
        kind: 'lifestyle' as const,
        source: 'site' as const,
        check: read.done.get(r.url) ?? null,
        look: read.looks!.get(r.url) ?? null
      })),
      { ratio: 1.1, phoneStrip: false }
    )
    expect(best).toMatchObject({ url: jar.url, checked: true })
  })

  it('asks only for columns a member may read: one refused fails them all', async () => {
    await readPhotoChecks(db as never, 'tenant', [jar.url])
    const folder = join(process.cwd(), 'supabase/migrations')
    const sql = readdirSync(folder)
      .map((name) => readFileSync(join(folder, name), 'utf8'))
      .join('\n')
    const granted = new Set(
      [
        ...sql.matchAll(
          /grant select \(([^)]*)\)\s+on public\.brand_photo_checks to authenticated/g
        )
      ].flatMap((m) => m[1]!.split(',').map((c) => c.trim()))
    )
    expect(granted.size).toBeGreaterThan(10)
    const asked = columns
      .split(',')
      .map((c) => c.split(':').at(-1)!.split('->')[0]!)
    expect(asked.filter((c) => !granted.has(c))).toEqual([])
  })
})

describe('the chat photo picker', () => {
  const view = (photos: { url: string; alt: string; focus: unknown }[]) =>
    ({ photos, brandLogo: null }) as unknown as PopupEditorView

  it('offers only checked photos and crops the chosen one around its subject', () => {
    const onChange = vi.fn()
    render(
      <ChatPhotoPicker
        content={parseContent({}).content}
        view={view([
          {
            url: 'https://cdn.example.com/walk.jpg',
            alt: 'Walk',
            focus: { x: 40, y: 20 }
          }
        ])}
        disabled={false}
        onChange={onChange}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Use image 1: Walk' }))
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        values: expect.objectContaining({
          image: 'https://cdn.example.com/walk.jpg'
        }),
        imageFocus: { url: 'https://cdn.example.com/walk.jpg', x: 40, y: 20 }
      })
    )
  })

  it('says photos are still being checked rather than asking for one', () => {
    render(
      <ChatPhotoPicker
        content={parseContent({}).content}
        view={
          {
            photos: [],
            brandLogo: null,
            photosChecking: 2
          } as unknown as PopupEditorView
        }
        disabled={false}
        onChange={() => {}}
      />
    )
    expect(screen.getByText(/still being checked/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Add a photo' })).toBeNull()
  })

  it('asks for a photo when no photo without words is available', () => {
    render(
      <ChatPhotoPicker
        content={parseContent({}).content}
        view={view([])}
        disabled={false}
        onChange={() => {}}
      />
    )
    expect(screen.getByRole('link', { name: 'Add a photo' })).toHaveAttribute(
      'href',
      '/brand/photos'
    )
  })
})
