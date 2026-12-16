import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { inlineAssets } from './inline-assets.mjs'

/** Reuse retained native C4 screenshots. Missing evidence never replays a Figma write. */
export async function uploadCloneGlyphs({ directory, job, planned, call }) {
  const required = new Set(
      planned.designs.flatMap((d) => d.fits.map((f) => f.screenshotDigest))
    ),
    images = new Map(),
    prefix =
      'textfit-' +
      job.id.slice(0, 8) +
      '-copy-' +
      planned.mapRound +
      '-' +
      planned.copyRound +
      '-'
  for (const name of await readdir(directory)) {
    if (!name.startsWith(prefix) || !name.endsWith('.receipt.json')) continue
    const saved = JSON.parse(await readFile(join(directory, name), 'utf8'))
    if (saved.execution.costUsd !== 0) throw Error('unexpected_model_usage')
    for (const image of inlineAssets(saved.provider)) {
      const digest = createHash('sha256').update(image.bytes).digest('hex')
      if (required.has(digest))
        images.set(digest, image.bytes.toString('base64'))
    }
  }
  if ([...required].some((d) => !images.has(d)))
    throw Error('clone_glyph_receipt_missing')
  const entries = [...images].map(([digest, base64]) => ({ digest, base64 }))
  for (let i = 0; i < entries.length; i += 6)
    await call({
      action: 'glyph-evidence',
      mapRound: planned.mapRound,
      copyRound: planned.copyRound,
      images: entries.slice(i, i + 6)
    })
  return { stored: entries.length }
}
