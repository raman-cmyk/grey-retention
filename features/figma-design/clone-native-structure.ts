import type { CloneNativeReadback } from './clone-native-readback'
import type { NativeCloneProof } from './clone-native-proof'

/** Compare logical paint order after collapsing only adjacent parts of one price/path group. */
export function cloneNativePaintOrder(
  proof: NativeCloneProof,
  native: CloneNativeReadback[number]
) {
  const expected = proof.elements
      .toSorted((a, b) => a.paintOrder - b.paintOrder)
      .map((e) => e.id),
    actual: string[] = []
  for (const n of native.nodes) {
    const id = n.logicalElementId ?? n.elementId
    if (actual.at(-1) !== id) actual.push(id)
  }
  return JSON.stringify(expected) === JSON.stringify(actual)
}

export function cloneNativeGradientMatches(
  expected: { angle: number; stops: { position: number; colour: string }[] },
  actual: unknown
) {
  if (!actual || typeof actual !== 'object') return false
  const a = actual as {
      type?: string
      gradientTransform?: number[][]
      gradientStops?: {
        position: number
        color: { r: number; g: number; b: number; a: number }
      }[]
    },
    angle = (expected.angle * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle),
    transform = [
      [c, s, 0.5 - 0.5 * c - 0.5 * s],
      [-s, c, 0.5 + 0.5 * s - 0.5 * c]
    ]
  return (
    a.type === 'GRADIENT_LINEAR' &&
    !!a.gradientTransform &&
    transform.every((row, i) =>
      row.every(
        (v, j) =>
          Math.abs(v - (a.gradientTransform?.[i]?.[j] ?? Infinity)) < 0.001
      )
    ) &&
    a.gradientStops?.length === expected.stops.length &&
    expected.stops.every((stop, i) => {
      const actual = a.gradientStops![i],
        hex = stop.colour.slice(1)
      return (
        Math.abs(stop.position - actual.position) < 0.001 &&
        Math.abs(actual.color.a - 1) < 0.001 &&
        ['r', 'g', 'b'].every(
          (channel, j) =>
            Math.abs(
              parseInt(hex.slice(j * 2, j * 2 + 2), 16) / 255 -
                actual.color[channel as 'r' | 'g' | 'b']
            ) < 0.005
        )
      )
    })
  )
}
