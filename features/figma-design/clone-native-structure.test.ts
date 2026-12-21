import { it, expect } from 'vitest'
import {
  cloneNativePaintOrder,
  cloneNativeGradientMatches
} from './clone-native-structure'
import type { NativeCloneProof } from './clone-native-proof'
import type { CloneNativeReadback } from './clone-native-readback'
it('keeps physical parts together and detects a foreground layer moved behind its background', () => {
  const proof = {
    elements: [
      { id: 'background', paintOrder: 0 },
      { id: 'price', paintOrder: 1 }
    ]
  } as NativeCloneProof
  const native = {
    nodes: [
      { elementId: 'background' },
      { elementId: 'price:main', logicalElementId: 'price' },
      { elementId: 'price:cents', logicalElementId: 'price' }
    ]
  } as CloneNativeReadback[number]
  expect(cloneNativePaintOrder(proof, native)).toBe(true)
  expect(
    cloneNativePaintOrder(proof, {
      ...native,
      nodes: native.nodes.toReversed()
    })
  ).toBe(false)
})
it('rejects a flattened, reversed or wrong-colour gradient', () => {
  const expected = {
      angle: 0,
      stops: [
        { position: 0, colour: '#000000' },
        { position: 1, colour: '#ffffff' }
      ]
    },
    actual = {
      type: 'GRADIENT_LINEAR',
      gradientTransform: [
        [1, 0, 0],
        [0, 1, 0]
      ],
      gradientStops: [
        { position: 0, color: { r: 0, g: 0, b: 0, a: 1 } },
        { position: 1, color: { r: 1, g: 1, b: 1, a: 1 } }
      ]
    }
  expect(cloneNativeGradientMatches(expected, actual)).toBe(true)
  expect(cloneNativeGradientMatches({ ...expected, angle: 90 }, actual)).toBe(
    false
  )
  expect(
    cloneNativeGradientMatches(expected, {
      ...actual,
      gradientStops: actual.gradientStops.toReversed()
    })
  ).toBe(false)
  expect(cloneNativeGradientMatches(expected, { type: 'SOLID' })).toBe(false)
})
