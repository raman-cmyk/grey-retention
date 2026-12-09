'use server'

import { createHash } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { livePublicDrive } from './drive-live'
import { persistPrivateAsset } from './intake'
import { driveFolder } from './public-drive'
import {
  driveBatchSize,
  type DriveListing,
  type DriveOutcome
} from './drive-types'

export async function previewDriveImages(
  link: string
): Promise<{ error: string } | DriveListing> {
  await requireRequestContext('client')
  if (process.env.AUTH_MODE === 'demo' || !(await createClient()))
    return { error: 'Sign in to import images.' }
  try {
    if (typeof link !== 'string' || link.length > 1000)
      return { error: 'Paste a Google Drive folder link.' }
    return await livePublicDrive.list(link)
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? error.message
          : 'Could not read this Drive folder.'
    }
  }
}

export async function importDriveImages(
  input: unknown
): Promise<{ error: string } | { outcomes: DriveOutcome[] }> {
  const context = await requireRequestContext('client')
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Sign in to import images.' }
  const parsed = z
    .object({
      link: z.string().max(1000),
      ids: z
        .array(z.string().regex(/^[\w-]{10,200}$/))
        .min(1)
        .max(driveBatchSize)
    })
    .safeParse(input)
  if (!parsed.success)
    return { error: 'Choose images from the folder preview.' }
  try {
    const folder = driveFolder(parsed.data.link)
    // Resolve membership and filenames from the server-side public listing; the browser cannot supply file URLs or metadata.
    const listing = await livePublicDrive.list(parsed.data.link)
    const files = listing.files.filter((f) => parsed.data.ids.includes(f.id))
    if (files.length !== new Set(parsed.data.ids).size)
      return { error: 'The folder changed. Preview it again before importing.' }
    const key = createHash('sha256')
      .update(
        JSON.stringify({
          actor: context.userId,
          folder: folder.id,
          ids: files.map((f) => f.id).sort()
        })
      )
      .digest('hex')
    // Downloaded originals use the existing upload intake and its tenant-scoped deduplication.
    const started = await db.rpc('begin_asset_import', {
      t: context.tenantId,
      key,
      source: 'upload'
    })
    if (started.error || !started.data)
      return { error: 'Import could not start. Check workspace access.' }
    const importId = started.data
    const outcomes: DriveOutcome[] = await Promise.all(
      files.map(async (file) => {
        try {
          const original = await livePublicDrive.download(file)
          const asset = await persistPrivateAsset(
            db,
            context.tenantId,
            context.userId,
            original,
            'upload'
          )
          const status = asset.duplicate ? 'duplicate' : 'stored'
          const saved = await db.rpc('record_import_item', {
            t: context.tenantId,
            import_id: importId,
            filename: `${file.id}/${file.name}`.slice(0, 250),
            asset: asset.id,
            status
          })
          if (saved.error)
            throw new Error(
              'The image was saved, but its import record needs retry.'
            )
          return { id: file.id, name: file.name, status }
        } catch {
          await db.rpc('record_import_item', {
            t: context.tenantId,
            import_id: importId,
            filename: `${file.id}/${file.name}`.slice(0, 250),
            status: 'failed',
            error_code: 'invalid_file'
          })
          return {
            id: file.id,
            name: file.name,
            status: 'failed',
            error:
              'Could not import. Check file access, format and the 10 MB limit.'
          }
        }
      })
    )
    const finished = await db.rpc('complete_asset_import', {
      t: context.tenantId,
      import_id: importId
    })
    revalidatePath('/brand')
    revalidatePath('/brand/assets')
    if (finished.error)
      return {
        error:
          'Images were processed, but the import record needs retry. Saved images are kept.'
      }
    return { outcomes }
  } catch {
    return {
      error:
        'Could not read this folder. Check link access, then try again. Saved images are kept.'
    }
  }
}
