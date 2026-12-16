// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import sharp from 'sharp'
const state = vi.hoisted(() => ({
  active: 0,
  max: 0,
  terminate: vi.fn(),
  parameters: vi.fn()
}))
vi.mock('tesseract.js', () => ({
  PSM: { AUTO: 3, SPARSE_TEXT: 11, SINGLE_LINE: 7 },
  createWorker: async () => ({
    setParameters: state.parameters,
    terminate: state.terminate,
    recognize: async () => {
      state.active++
      state.max = Math.max(state.max, state.active)
      await Promise.resolve()
      state.active--
      return {
        data: {
          tsv: 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n5\t1\t1\t1\t1\t1\t2\t2\t10\t10\t95\tHello'
        }
      }
    }
  })
}))
import { referenceTextDetector } from './clone-ocr.mjs'
describe('local OCR worker lifecycle', () => {
  it('serializes section callers, deduplicates passes and closes before accepting more work', async () => {
    state.active = 0
    state.max = 0
    const png = await sharp({
        create: { width: 20, height: 20, channels: 3, background: 'white' }
      })
        .png()
        .toBuffer(),
      worker = await referenceTextDetector()
    const [a, b] = await Promise.all([
      worker.measureDetailed('s1', png),
      worker.measureDetailed('s2', png)
    ])
    expect(state.max).toBe(1)
    expect(a).toHaveLength(1)
    expect(b).toHaveLength(1)
    expect(a[0].words).toHaveLength(1)
    expect(a[0].words[0].box.width).toBeCloseTo(10 / 3)
    await worker.close()
    expect(state.terminate).toHaveBeenCalled()
    await expect(worker.measureDetailed('s3', png)).rejects.toThrow('closed')
  })
})
