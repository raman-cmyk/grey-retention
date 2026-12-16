// @vitest-environment node
import { it, expect } from 'vitest'
import {
  calibratedCloneFonts,
  type CloneFontProbe
} from './clone-font-calibration'
import { imageDigest } from './clone-quality'
import type { NativeInkFit } from './clone-native-text'
it('calibrates on source ink before copy, binds actual font/text receipts, and rejects missing evidence', () => {
  const probe: CloneFontProbe = {
    sectionIndex: 0,
    elementId: 'heading',
    runIndex: 0,
    sourceWordId: 'word',
    sourceInkHeight: 20,
    spec: {
      id: 'probe',
      sectionIndex: 0,
      box: { x: 0, y: 0, width: 2000, height: 200 },
      text: 'Source',
      align: 'left',
      referenceLines: 1,
      role: 'font_calibration',
      runs: [
        {
          text: 'Source',
          font: {
            family: 'Brand',
            weight: 700,
            italic: false,
            size: 100,
            lineHeight: 140,
            letterSpacing: 0
          },
          colour: '#000000'
        }
      ]
    }
  }
  const receipt: NativeInkFit = {
    id: 'probe',
    sectionIndex: 0,
    textDigest: imageDigest(Buffer.from('Source')),
    fontDigest: imageDigest(
      Buffer.from(JSON.stringify(probe.spec.runs.map((r) => r.font)))
    ),
    screenshotDigest: 'a'.repeat(64),
    box: probe.spec.box,
    ink: { x: 0, y: 0, width: 200, height: 80 },
    offset: { x: 0, y: 0 },
    frame: { width: 2000, height: 140 },
    lineCount: 1,
    fits: true,
    reason: 'Actual native pixels'
  }
  expect(calibratedCloneFonts([probe], [receipt])[0].size).toBe(25)
  expect(() => calibratedCloneFonts([probe], [])).toThrow('coverage')
  expect(() =>
    calibratedCloneFonts([probe], [{ ...receipt, textDigest: 'b'.repeat(64) }])
  ).toThrow('receipt_mismatch')
  expect(() =>
    calibratedCloneFonts([probe], [{ ...receipt, lineCount: 2 }])
  ).toThrow('receipt_mismatch')
})
