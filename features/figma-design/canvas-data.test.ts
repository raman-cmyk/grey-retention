import { describe, it, expect } from 'vitest'
import {
  stripCanvasCredentials,
  restoreCanvasSources,
  canvasAssetIdentity
} from './canvas-data'
describe('credential-free canvas provenance', () => {
  it('removes bearer queries while preserving public image sizing and JSON keys', () => {
    const signed =
      'https://storage.example/storage/v1/object/sign/cut/a.png?token=private&width=300'
    const publicUrl = 'https://cdn.example/a.png?v=2&width=300'
    const encoded = JSON.stringify({
      [signed]: { src: signed },
      publicUrl,
      notes: JSON.stringify({ url: signed })
    })
    const cleaned = JSON.parse(stripCanvasCredentials(encoded))
    expect(JSON.stringify(cleaned)).not.toContain('private')
    expect(cleaned[canvasAssetIdentity(signed)].src).toBe(
      canvasAssetIdentity(signed)
    )
    expect(cleaned.publicUrl).toBe(publicUrl)
    expect(JSON.parse(cleaned.notes).url).not.toContain('?')
    expect(
      stripCanvasCredentials('https://s3.example/a.png?X-Amz-Signature=secret')
    ).toBe(canvasAssetIdentity('https://s3.example/a.png'))
  })
  it('resolves returned native references only in the private worker', () => {
    const full = 'https://storage.example/a.png?token=private'
    expect(
      restoreCanvasSources(
        {
          src: canvasAssetIdentity(full),
          other: 'https://other.example/b.png'
        },
        [full]
      )
    ).toEqual({ src: full, other: 'https://other.example/b.png' })
  })
})
