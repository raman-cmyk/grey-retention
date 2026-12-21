// @vitest-environment node
import { it, expect, vi } from 'vitest'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { measureNativeCloneText } from './clone-text-fit.mjs'
import { imageDigest } from '../../features/figma-design/clone-quality'
import type { NativeTextSpec } from '../../features/figma-design/clone-native-text'
it('measures supplied native screenshot ink, reuses completed receipts, and refuses changed inputs', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gros-native-fit-'))
  try {
    const spec: NativeTextSpec = {
      id: 'heading',
      sectionIndex: 0,
      box: { x: 0, y: 0, width: 100, height: 30 },
      text: 'Example',
      align: 'left',
      referenceLines: 1,
      role: 'headline',
      runs: [
        {
          text: 'Example',
          font: {
            family: 'Brand',
            weight: 400,
            italic: false,
            size: 24,
            lineHeight: 30,
            letterSpacing: 0
          },
          colour: '#000000'
        }
      ]
    }
    const png = await sharp(
      Buffer.from(
        '<svg width="140" height="70"><rect width="140" height="70" fill="white"/><rect x="22" y="27" width="40" height="20" fill="black"/></svg>'
      )
    )
      .png()
      .toBuffer()
    const perform = vi.fn(async (dir: string, stage: string) => {
      await writeFile(join(dir, stage + '.intent.json'), '{}')
      return {
        execution: { subtype: 'success', costUsd: 0, result: '' },
        provider: {
          structuredContent: {
            temporaryNodesRemoved: true,
            createdNodeIds: [],
            measurements: [
              {
                id: spec.id,
                sectionIndex: 0,
                textDigest: imageDigest(Buffer.from(spec.text)),
                fontDigest: imageDigest(
                  Buffer.from(JSON.stringify(spec.runs.map((r) => r.font)))
                ),
                width: 100,
                height: 30,
                lineHeight: 30,
                nodeX: 20,
                nodeY: 20
              }
            ]
          },
          content: [
            {
              type: 'image',
              mimeType: 'image/png',
              data: png.toString('base64')
            }
          ]
        }
      }
    })
    const input = {
      directory,
      tenantId: '11111111-1111-4111-8111-111111111111',
      jobId: '22222222-2222-4222-8222-222222222222',
      pageId: '1:2',
      fileKey: 'fixture',
      sessionId: 'session',
      round: 0,
      specs: [spec],
      perform
    }
    const first = await measureNativeCloneText(input)
    expect(first[0]).toMatchObject({
      fits: true,
      lineCount: 1,
      offset: { x: 2, y: 7 },
      ink: { width: 40, height: 20 }
    })
    expect(await measureNativeCloneText(input)).toEqual(first)
    expect(perform).toHaveBeenCalledOnce()
    await expect(
      measureNativeCloneText({
        ...input,
        specs: [{ ...spec, text: 'Changed' }]
      })
    ).rejects.toThrow('inputs_changed')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
