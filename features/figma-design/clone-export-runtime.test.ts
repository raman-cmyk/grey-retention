// @vitest-environment node
import { it, expect, vi } from 'vitest'
import sharp from 'sharp'
vi.mock('server-only', () => ({}))
const m = vi.hoisted(() => ({ readImage: vi.fn() }))
vi.mock('./clone-native-metrics', () => ({
  readClonePrivateImage: m.readImage
}))
vi.mock('./clone-runtime-source', () => ({
  originalFor: () => ({ blueprint: {} })
}))
vi.mock('./clone-images', async (original) => ({
  ...(await original<typeof import('./clone-images')>()),
  referenceRegions: () => ({
    width: 600,
    height: 100,
    regions: [{ sectionId: 'header' }]
  })
}))
import { checkNativeCloneExport } from './clone-export-runtime'
import { imageDigest } from './clone-quality'
import type { FigmaJob } from './jobs'
import type { CaptureDesign } from '@/features/email-replica/capture'
const job = {
  id: '11111111-1111-4111-8111-111111111111',
  lease_token: '22222222-2222-4222-8222-222222222222'
} as FigmaJob
const input = {
  action: 'check-export',
  job: job.id,
  lease: job.lease_token,
  round: 0,
  mapRound: 0,
  copyRound: 0,
  html: '<div data-gros-live="title">Skin care</div>'
}
async function ports(
  options: {
    failedQuality?: boolean
    differentPixels?: boolean
    hiddenPhone?: boolean
    overflowPhone?: boolean
  } = {}
) {
  const image = async (background: string) =>
      sharp({ create: { width: 600, height: 100, channels: 3, background } })
        .png()
        .toBuffer(),
    native = await image('white'),
    other = await image('black'),
    phone = Buffer.from('actual-phone-bytes'),
    run = vi.fn(
      async (
        _key: unknown,
        _data: unknown,
        schema: { parse: (v: unknown) => unknown },
        execute: () => unknown
      ) => schema.parse(await execute())
    ),
    store = {
      read: async (key: string) => {
        if (key.startsWith('quality:')) {
          if (options.failedQuality) throw Error('quality failed')
          return { pass: true }
        }
        if (key.startsWith('native-evidence:'))
          return {
            figma: { fileKey: 'synthetic-file', frameId: '1:2' },
            nativeDigest: imageDigest(native),
            sourceDigest: 'a'.repeat(64),
            desktopPath: 'owned-path',
            readback: [
              {
                index: 0,
                nodes: [
                  {
                    elementId: 'title',
                    type: 'TEXT',
                    characters: 'Skin care',
                    rotation: 0,
                    link: ''
                  }
                ]
              }
            ]
          }
        if (key.startsWith('native-proof:'))
          return { elements: [{ id: 'title', text: { live: true } }] }
        throw Error('unexpected read')
      },
      run
    } as never,
    capture = vi.fn(async (_html: string, width = 600) => ({
      bytes: width === 375 ? phone : options.differentPixels ? other : native,
      width: width === 375 && options.overflowPhone ? 600 : width,
      height: 100,
      sections: [],
      overflow: width === 375 && options.overflowPhone,
      markedText: [
        {
          id: 'title',
          text: 'Skin care',
          visible: !(width === 375 && options.hiddenPhone),
          inside: true
        }
      ]
    })) satisfies CaptureDesign
  m.readImage.mockResolvedValue(native)
  return { store, run, capture, native, phone }
}
it('produces acceptance only from independent quality and a measured export, binding both previews', async () => {
  const p = await ports(),
    result = await checkNativeCloneExport(
      {} as never,
      job,
      p.store,
      input,
      p.capture
    )
  expect(result.pass).toBe(true)
  expect(p.run.mock.calls[0][0]).toBe('acceptance')
  expect(p.run.mock.calls[0][1]).toMatchObject({
    proof: {
      phoneDigest: imageDigest(p.phone),
      nativeDigest: imageDigest(p.native),
      htmlDigest: imageDigest(Buffer.from(input.html)),
      exportSsim: 1
    }
  })
})
it('blocks differing pixels, hidden live text and phone overflow without an acceptance receipt', async () => {
  for (const options of [
    { differentPixels: true },
    { hiddenPhone: true },
    { overflowPhone: true }
  ]) {
    const p = await ports(options),
      result = await checkNativeCloneExport(
        {} as never,
        job,
        p.store,
        input,
        p.capture
      )
    expect(result.pass).toBe(false)
    expect(p.run).not.toHaveBeenCalled()
  }
})
it('cannot render or accept failed quality or copy changed after native review', async () => {
  const p = await ports({ failedQuality: true })
  await expect(
    checkNativeCloneExport({} as never, job, p.store, input, p.capture)
  ).rejects.toThrow('quality failed')
  expect(p.capture).not.toHaveBeenCalled()
  const q = await ports()
  expect(
    (
      await checkNativeCloneExport(
        {} as never,
        job,
        q.store,
        { ...input, html: '<p>Different</p>' },
        q.capture
      )
    ).pass
  ).toBe(false)
  expect(q.capture).not.toHaveBeenCalled()
  expect(q.run).not.toHaveBeenCalled()
})
