import 'server-only'
import { logger } from '@/lib/logger'
import { untyped } from './data'

/**
 * ONB-202: which photos this version of the photo reader can read that an
 * earlier one could not.
 *
 * When a fix makes a failure reason readable, raise `version` by one and
 * list the reason (`brand_photo_checks.error_code`) in `fixed`. The photos
 * that used all their tries on it are then queued again by the next sweep.
 * Every photo gets at most one new set of tries per version, so a photo
 * that still cannot be read stops again and never loops.
 *
 * Version 2: AVIF (also under the general HEIF label) and GIF photos.
 */
export const photoReader = { version: 2, fixed: ['unsupported_image'] }

/** Photos queued again by one sweep at most; the next sweep takes the rest. */
export const reviveBatch = 200

/**
 * Queues again the photos whose failure reason this reader version fixed.
 * Returns how many; a problem is logged and counts as none, never thrown.
 */
export async function revivePhotoChecks(db: unknown): Promise<number> {
  const failed = (code?: string) => {
    logger.warn('popups.photo_checks_not_revived', {
      code: code ?? 'revive_failed'
    })
    return 0
  }
  try {
    const revived = await untyped(db).rpc('revive_photo_checks', {
      reader: photoReader.version,
      codes: photoReader.fixed,
      max_rows: reviveBatch
    })
    if (revived.error) return failed(revived.error.code)
    const count = typeof revived.data === 'number' ? revived.data : 0
    if (count) logger.info('popups.photo_checks_revived', { count })
    return count
  } catch {
    return failed()
  }
}
