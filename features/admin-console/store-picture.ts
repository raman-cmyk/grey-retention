import 'server-only'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { z } from 'zod'
import { sniffImage } from '@/features/inbox/images'
import { createServiceClient } from '@/lib/supabase/service'

/** A picture a super admin uploaded: stored as WebP, or why it was not. */
export async function storePicture(
  file: File,
  bucket: string,
  /** The largest it is kept, in pixels. */
  size: { width: number; height: number }
) {
  const storage = createServiceClient()?.storage.from(bucket)
  if (!storage) return { error: 'Pictures cannot be uploaded here right now.' }
  const bytes = Buffer.from(await file.arrayBuffer())
  let picture: Buffer
  try {
    const type = sniffImage(bytes)?.contentType
    if (!type || type === 'image/gif') throw new Error('Not a photo')
    picture = await sharp(bytes, { limitInputPixels: 32_000_000 })
      .rotate()
      .resize({ ...size, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer()
  } catch {
    return { error: 'This picture could not be read. Use a PNG, JPG or WebP.' }
  }
  const id = randomUUID()
  const { error } = await storage.upload(`${id}.webp`, picture, {
    contentType: 'image/webp'
  })
  return error
    ? { error: 'The picture could not be saved. Try again.' }
    : { id, remove: () => storage.remove([`${id}.webp`]) }
}

/**
 * One of those pictures. The same one shows in every store and holds nothing
 * of a store, so it opens for anyone with its address: a random id that
 * never changes.
 */
export async function servePicture(bucket: string, id: string) {
  const db = createServiceClient()
  if (!z.uuid().safeParse(id).success || !db)
    return new Response(null, { status: 404 })
  const file = await db.storage.from(bucket).download(`${id}.webp`)
  if (file.error || !file.data) return new Response(null, { status: 404 })
  return new Response(file.data, {
    headers: {
      'Content-Type': 'image/webp',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=31536000, immutable'
    }
  })
}
