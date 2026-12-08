import { describe, expect, it } from 'vitest'
import { maxReplicaFonts, replicaFonts } from './fonts'

const face = (family: string, url: string, weight?: number) => ({
  family,
  url,
  ...(weight !== undefined ? { weight } : {})
})

describe('replicaFonts', () => {
  it('takes the heading and body fonts, their faces in turn', () => {
    const out = replicaFonts([
      {
        family: 'Other',
        roles: [],
        faces: [face('Other', 'https://f.example/o.woff2')]
      },
      {
        family: 'Body',
        roles: ['body'],
        faces: [
          face('Body', 'https://f.example/b4.woff2', 400),
          face('Body', 'https://f.example/b7.woff2', 700)
        ]
      },
      {
        family: 'Head',
        roles: ['heading'],
        faces: [face('Head', 'https://f.example/h.woff2', 800)]
      }
    ])
    expect(out.map((f) => f.url)).toEqual([
      'https://f.example/h.woff2',
      'https://f.example/b4.woff2',
      'https://f.example/b7.woff2'
    ])
  })

  it('leaves out faces with a bad name, link or weight', () => {
    const out = replicaFonts([
      {
        family: 'Head',
        roles: ['heading'],
        faces: [
          face('Head', 'http://f.example/plain.woff2'),
          face('Head', 'https://u:p@f.example/creds.woff2'),
          face('Head', 'https://f.example:8443/port.woff2'),
          face('Head', 'https://f.example/heavy.woff2', 950),
          face('Head', 'not a url'),
          face('Other', 'https://f.example/other.woff2'),
          face('Head', 'https://f.example/ok.woff2', 400)
        ]
      }
    ])
    expect(out).toEqual([
      { family: 'Head', url: 'https://f.example/ok.woff2', weight: 400 }
    ])
  })

  it('loads at most the maximum and handles no fonts', () => {
    const faces = Array.from({ length: 6 }, (_, i) =>
      face('Head', `https://f.example/${i}.woff2`)
    )
    expect(
      replicaFonts([{ family: 'Head', roles: ['heading'], faces }])
    ).toHaveLength(maxReplicaFonts)
    expect(replicaFonts(undefined)).toEqual([])
  })
})
