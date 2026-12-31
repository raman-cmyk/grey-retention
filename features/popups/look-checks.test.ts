import { describe, expect, it } from 'vitest'
import { compileTemplate, parseSchema } from './compile'
import { parseContent } from './content'
import { contrast } from './contrast'
import {
  chooseFont,
  choosePicture,
  colorFixes,
  fontChoices,
  usedColors
} from './look-checks'
import { splitStyles } from './samples/split'
import { colorSlots } from './slots'

const a = 'https://cdn.example.com/a.jpg'
const b = 'https://cdn.example.com/b.jpg'
const photos = [{ url: a, focus: { x: 40, y: 20 } }, { url: b }]
const start = () =>
  parseContent({
    values: { image: b },
    imageUnchecked: { url: b },
    phoneImage: { url: b }
  }).content

describe('choosing a picture', () => {
  it('crops around its subject and is no longer a photo being checked', () => {
    const next = choosePicture(start(), photos, 'image', a)
    expect(next.values.image).toBe(a)
    expect(next.sources.image).toBe('owner')
    expect(next.imageFocus).toEqual({ url: a, x: 40, y: 20 })
    expect(next.imageUnchecked).toBeUndefined()
    // The phone page keeps its own.
    expect(next.phoneImage).toEqual({ url: b })
    expect(
      choosePicture(next, photos, 'image', 'https://x.example.com/c.png')
        .imageFocus
    ).toBeUndefined()
  })
  it('stays away once the owner removed it', () => {
    const next = choosePicture(start(), photos, 'image', '')
    expect(next.values.image).toBe('')
    expect(next.sources.image).toBe('owner')
    expect(next.imageUnchecked).toBeUndefined()
  })
  it('gives the phone page its own, or the same as the others', () => {
    const next = choosePicture(start(), photos, 'phoneImage', a)
    expect(next.phoneImage).toEqual({ url: a })
    expect(next.values.image).toBe(b)
    expect(choosePicture(next, photos, 'phoneImage', '').phoneImage).toBe(
      undefined
    )
    expect(choosePicture(next, photos, 'phoneImage', b).phoneImage).toBe(
      undefined
    )
  })
  it('keeps fields it does not know', () => {
    const content = { ...start(), other: { x: 1 } }
    expect(choosePicture(content, photos, 'image', a)).toMatchObject({
      other: { x: 1 }
    })
  })
})

describe('colors', () => {
  it('finds text that is hard to read and a color that is not', () => {
    const { values } = parseContent({
      values: {
        primary: '#ffe08a',
        onPrimary: '#ffffff',
        surface: '#101010',
        text: '#1c1c1c',
        muted: '#5c5c5c'
      }
    }).content
    const fixes = colorFixes(values, colorSlots)
    expect(Object.keys(fixes).sort()).toEqual(['muted', 'onPrimary', 'text'])
    expect(contrast(fixes.onPrimary!, values.primary)).toBeGreaterThan(4.5)
    expect(contrast(fixes.text!, values.surface)).toBeGreaterThan(4.5)
    expect(contrast(fixes.muted!, values.surface)).toBeGreaterThan(4.5)
    expect(colorFixes(parseContent({}).content.values, colorSlots)).toEqual({})
  })
  it('offers only the colors a style draws with', () => {
    const s = splitStyles[0]!
    const split = compileTemplate({
      html: s.html,
      css: s.css,
      schema: parseSchema(s.schema)
    }).compiled
    expect(usedColors(split)).not.toContain('muted')
    expect(
      usedColors(compileTemplate({ html: '<h2>Hi</h2>', css: '' }).compiled)
    ).toEqual([...colorSlots])
  })
})

describe('fonts', () => {
  const face = (family: string, n = 1) => ({
    family,
    url: `https://cdn.example.com/${family}-${n}.woff2`,
    weight: 400,
    italic: false
  })
  it('loads only the files of the fonts in use', () => {
    const content = parseContent({
      values: { headingFont: 'Old', bodyFont: 'Old' }
    }).content
    content.fontFaces = Array.from({ length: 8 }, (_, i) => face('Old', i))
    const choices = fontChoices(
      [{ family: 'New', faces: [face('New')] }],
      content
    )
    expect(choices.map((c) => c.family)).toEqual(['New', 'Old'])
    const one = chooseFont(content, choices, 'headingFont', 'New')
    expect(one.fontFaces).toContainEqual(face('New'))
    const both = chooseFont(one, choices, 'bodyFont', 'New')
    expect(both.fontFaces).toEqual([face('New')])
    expect(chooseFont(both, choices, 'bodyFont', 'Old').fontFaces).toHaveLength(
      3
    )
  })
})
