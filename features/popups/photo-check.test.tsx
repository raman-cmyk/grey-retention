import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
vi.mock('server-only', () => ({}))
import { InMemoryMemoryStore } from '@/features/agents/memory'
import { InMemoryRunLog } from '@/features/agents/runtime'
import type { ImageFetcher } from '@/lib/providers/image-fetch'
import { generateContent, type BrandInputs } from './brand-values'
import { buildPopup } from './build'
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
  type PhotoCheck
} from './photo-check'
import { modelChecker, runPhotoChecks } from './photo-check-worker'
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
  const fakeDb = (claimed: unknown[]) => {
    const calls: Call[] = []
    const db = {
      rpc: async (fn: string, args?: Record<string, unknown>) => {
        calls.push({ fn, args })
        return fn === 'claim_photo_checks'
          ? { data: claimed, error: null }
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

  it('stores each claimed check once and gives back a failed try', async () => {
    const { db, calls } = fakeDb([
      row('https://cdn.example.com/walk.jpg'),
      row('https://cdn.example.com/broken.jpg')
    ])
    const run = await runPhotoChecks(db as never, {
      checker: {
        mode: 'model',
        check: async ({ url }) =>
          url.endsWith('walk.jpg')
            ? { ok: true, check: check(), by: 'model', model: 'test-model' }
            : { ok: false, code: 'fetch_broken' }
      }
    })
    expect(run).toEqual({ checked: 1, failed: 1, mode: 'model' })
    expect(calls.map((c) => c.fn)).toEqual([
      'claim_photo_checks',
      'finish_photo_check',
      'fail_photo_check'
    ])
    expect(calls[1]!.args).toMatchObject({
      address: 'https://cdn.example.com/walk.jpg',
      lease: '00000000-0000-4000-8000-00000000aaaa',
      result: { hasText: false, checkedBy: 'model', model: 'test-model' }
    })
    expect(calls[2]!.args).toMatchObject({ code: 'fetch_broken' })
  })

  it('starts no new photo once its time is used up', async () => {
    const { db, calls } = fakeDb([
      row('https://cdn.example.com/a.jpg'),
      row('https://cdn.example.com/b.jpg')
    ])
    let clock = 0
    await runPhotoChecks(db as never, {
      now: () => clock,
      budgetMs: 100,
      checker: {
        mode: 'sample',
        check: async () => {
          clock += 200
          return { ok: true, check: check(), by: 'sample' }
        }
      }
    })
    expect(calls.filter((c) => c.fn === 'finish_photo_check')).toHaveLength(1)
  })

  it('sends the picture to the vision agent on the cheapest tier and keeps its answer', async () => {
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])
    const fetcher: ImageFetcher = {
      fetch: async () => ({ ok: true, bytes: jpeg })
    }
    const answer = check({ type: 'product', focalX: 0.2 })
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
      '/brand'
    )
  })
})
