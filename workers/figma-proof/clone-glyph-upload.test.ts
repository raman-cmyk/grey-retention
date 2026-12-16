// @vitest-environment node
import { it, expect, vi } from 'vitest'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { imageDigest } from '../../features/figma-design/clone-quality'
import { uploadCloneGlyphs } from './clone-glyph-upload.mjs'
it('uploads only glyph bytes bound to the completed C4 screenshot receipt and stops on missing evidence', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'clone-glyphs-'))
  try {
    const png = await sharp({
        create: { width: 50, height: 50, channels: 3, background: 'white' }
      })
        .png()
        .toBuffer(),
      digest = imageDigest(png),
      job = { id: '11111111-1111-4111-8111-111111111111' },
      planned = {
        mapRound: 0,
        copyRound: 0,
        designs: [{ fits: [{ screenshotDigest: digest }] }]
      },
      call = vi.fn(async (body: Record<string, unknown>) => {
        void body
        return { stored: 1 }
      })
    await writeFile(
      join(directory, 'textfit-11111111-copy-0-0-0.receipt.json'),
      JSON.stringify({
        execution: { costUsd: 0 },
        provider: {
          content: [
            {
              type: 'image',
              mimeType: 'image/png',
              data: png.toString('base64')
            }
          ]
        }
      })
    )
    await writeFile(
      join(directory, 'textfit-11111111-copy-1-0-0.receipt.json'),
      'not a matching receipt'
    )
    expect(await uploadCloneGlyphs({ directory, job, planned, call })).toEqual({
      stored: 1
    })
    expect(call.mock.calls[0]).toEqual([
      {
        action: 'glyph-evidence',
        mapRound: 0,
        copyRound: 0,
        images: [{ digest, base64: png.toString('base64') }]
      }
    ])
    call.mockClear()
    await expect(
      uploadCloneGlyphs({
        directory,
        job,
        planned: {
          ...planned,
          designs: [{ fits: [{ screenshotDigest: 'a'.repeat(64) }] }]
        },
        call
      })
    ).rejects.toThrow('clone_glyph_receipt_missing')
    expect(call).not.toHaveBeenCalled()
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
