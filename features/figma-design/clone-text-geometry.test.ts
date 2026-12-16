// @vitest-environment node
import { it, expect } from 'vitest'
import { rotatedCloneInkPosition } from './clone-text-geometry'
import { canonicalCloneText } from './clone-canonical-text'
import type { DetectedCloneElement } from './clone-detection'
import type { MeasuredReferenceAnalysis } from './clone-reference-analysis-schema'
it('positions rotated native glyph corners at the actual source ink top-left', () => {
  for (const angle of [-15, 0, 15]) {
    const p = rotatedCloneInkPosition(
        { x: 100, y: 200 },
        { x: 2, y: 8 },
        { width: 80, height: 20 },
        angle
      ),
      a = (angle * Math.PI) / 180,
      points = [
        [2, 8],
        [82, 8],
        [2, 28],
        [82, 28]
      ].map(([x, y]) => ({
        x: p.x + x * Math.cos(a) - y * Math.sin(a),
        y: p.y + x * Math.sin(a) + y * Math.cos(a)
      }))
    expect(Math.min(...points.map((p) => p.x))).toBeCloseTo(100)
    expect(Math.min(...points.map((p) => p.y))).toBeCloseTo(200)
  }
})
it('deduplicates repeated OCR words without duplicating copy or losing a genuine bold run', () => {
  const run = {
      font_category: 'sans' as const,
      weight: 400,
      italic: false,
      colour: '#222222'
    },
    word = (id: string, text: string, x: number) => ({
      id,
      text,
      box: { x, y: 20, width: 40, height: 15 },
      confidence: 1,
      ink_colour: '#222222',
      ink_density: 0.3,
      cap_height_px: 15
    }),
    members = [
      { id: 'a', words: [word('w1', 'Daily', 0), word('w2', 'care', 50)] },
      { id: 'b', words: [word('w3', 'Daily', 0)] }
    ] as DetectedCloneElement[],
    semantic = [
      {
        id: 'a',
        role: 'body',
        text: {
          runs: [
            { ...run, text: 'Daily', word_ids: ['w1'] },
            { ...run, weight: 700, text: 'care', word_ids: ['w2'] }
          ]
        }
      },
      {
        id: 'b',
        role: 'body',
        text: { runs: [{ ...run, text: 'Daily', word_ids: ['w3'] }] }
      }
    ] as MeasuredReferenceAnalysis['elements']
  const result = canonicalCloneText(semantic, members, 0)
  expect(result.words.map((w) => w.text)).toEqual(['Daily', 'care'])
  expect(result.runs.map((r) => r.weight)).toEqual([400, 700])
})
