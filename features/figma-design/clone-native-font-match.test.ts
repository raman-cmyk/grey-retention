// @vitest-environment node
import { it, expect } from 'vitest'
import { cloneNativeFontMatch } from './clone-native-font-match'
import type { NativeTextSpec } from './clone-native-text'
import type { CloneNativeReadback } from './clone-native-readback'
it('checks actual saved styled glyphs, allowing only whitespace range merging', () => {
  const base = {
      family: 'Brand',
      weight: 400,
      italic: false,
      size: 20,
      lineHeight: 24,
      letterSpacing: 0
    },
    spec = {
      text: 'Soft care',
      runs: [
        { text: 'Soft', font: base, colour: '#111111' },
        { text: ' care', font: { ...base, weight: 700 }, colour: '#111111' }
      ]
    } as NativeTextSpec,
    node = {
      type: 'TEXT',
      characters: 'Soft care',
      visible: true,
      opacity: 1,
      textDecoration: 'NONE',
      fontRuns: [
        {
          text: 'Soft ',
          family: 'Brand',
          style: 'Regular',
          size: 20,
          lineHeight: 24,
          tracking: 0,
          colour: '#111111'
        },
        {
          text: 'care',
          family: 'Brand',
          style: 'Bold',
          size: 20,
          lineHeight: 24,
          tracking: 0,
          colour: '#111111'
        }
      ]
    } as CloneNativeReadback[number]['nodes'][number],
    fonts = [
      { family: 'Brand', style: 'Regular' },
      { family: 'Brand', style: 'Bold' }
    ]
  expect(cloneNativeFontMatch(spec, node, fonts)).toBe(true)
  node.fontRuns![1].style = 'Regular'
  expect(cloneNativeFontMatch(spec, node, fonts)).toBe(false)
  node.fontRuns![1].style = 'Bold'
  node.visible = false
  expect(cloneNativeFontMatch(spec, node, fonts)).toBe(false)
})
