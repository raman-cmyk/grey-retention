import { describe, expect, it } from 'vitest'
import type { DesignPhoto } from '@/features/photo-tags/tags'
import { photoCropIssues, photoCrops } from './photo-crop'

const photo = (over: Partial<DesignPhoto>): DesignPhoto => ({
  id: 'P1',
  url: 'https://cdn.shop.example/jar.jpg',
  kind: 'infographic',
  text: 'large',
  people: false,
  background: 'plain',
  crop: 'whole',
  aspect: 1,
  product: null,
  about: 'A jar with labels',
  ...over
})

describe('photo crop check', () => {
  const jar = photo({})
  const cut = photo({
    id: 'C1',
    url: 'https://cutouts.gros.invalid/p1.png',
    kind: 'cutout',
    text: 'none',
    crop: 'any'
  })

  it('flags a photo with words put in a circle, on itself or on a box around it', () => {
    expect(
      photoCrops(
        `<img src="${jar.url}" alt="x" style="width:300px;height:300px;border-radius:50%">`,
        [jar]
      )
    ).toEqual([{ photo: jar, how: 'circle' }])
    expect(
      photoCrops(
        `<div style="width:300px;border-radius:150px;overflow:hidden"><img src="${jar.url}" alt="x" width="300"></div>`,
        [jar]
      )
    ).toEqual([{ photo: jar, how: 'circle' }])
  })

  it('flags cover crops and boxes of another shape', () => {
    expect(
      photoCrops(`<img src="${jar.url}" alt="x" style="object-fit:cover">`, [
        jar
      ])[0]?.how
    ).toBe('cover')
    expect(
      photoCrops(`<img src="${jar.url}" alt="x" width="600" height="200">`, [
        jar
      ])[0]?.how
    ).toBe('box')
  })

  it('accepts the photo shown whole, and a cut-out in a circle', () => {
    expect(
      photoCrops(
        `<img src="${jar.url}" alt="x" width="300" height="300" style="object-fit:contain">`,
        [jar]
      )
    ).toEqual([])
    expect(
      photoCrops(
        `<img src="${jar.url}" alt="x" style="width:100%;border-radius:8px">`,
        [jar]
      )
    ).toEqual([])
    expect(
      photoCrops(
        `<img src="${cut.url}" alt="x" style="width:300px;height:300px;border-radius:50%">`,
        [jar, cut]
      )
    ).toEqual([])
  })

  it('names the section, the photo and the fix', () => {
    const [issue] = photoCropIssues(
      `<img src="${jar.url}" alt="x" style="border-radius:50%">`,
      [jar],
      3
    )
    expect(issue).toMatch(
      /^Section 3: Photo P1 has words or badges on it but is shown in a circle/
    )
    expect(issue).toContain('cut-out')
  })
})
