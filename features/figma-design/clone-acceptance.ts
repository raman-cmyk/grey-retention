import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { CloneStageStore, readCloneRuntime } from './clone-stage-store'
import type { FigmaJob, FigmaReceipt } from './jobs'
import { imageDigest } from './clone-quality'
export const cloneAcceptanceSchema = z.strictObject({
  pass: z.literal(true),
  fileKey: z.string(),
  frameId: z.string(),
  htmlDigest: z.string().regex(/^[a-f0-9]{64}$/),
  nativeDigest: z.string().regex(/^[a-f0-9]{64}$/),
  phoneDigest: z.string().regex(/^[a-f0-9]{64}$/),
  sourceDigest: z.string().regex(/^[a-f0-9]{64}$/),
  exportSsim: z.number().min(0.95).max(1),
  round: z.int().min(0).max(3)
})
/** A worker receipt cannot bypass unresolved staged quality or export checks. */
export async function requireCloneAcceptance(
  db: SupabaseClient<Database>,
  job: FigmaJob,
  receipt: FigmaReceipt,
  previews: { base64: string }[]
) {
  if (
    job.request.intent !== 'exact-clone' ||
    !(await readCloneRuntime(db, job.tenant_id))
  )
    return
  const proof = await new CloneStageStore(db, job).read(
    'acceptance',
    cloneAcceptanceSchema
  )
  const reference = z
    .object({ base64: z.string() })
    .parse(job.request.referenceImage)
  if (
    proof.fileKey !== receipt.figma.fileKey ||
    proof.frameId !== receipt.figma.frameId ||
    proof.htmlDigest !== imageDigest(Buffer.from(receipt.draft.html)) ||
    proof.nativeDigest !==
      imageDigest(Buffer.from(previews[0].base64, 'base64')) ||
    previews.length !== 2 ||
    proof.phoneDigest !==
      imageDigest(Buffer.from(previews[1].base64, 'base64')) ||
    proof.sourceDigest !== imageDigest(Buffer.from(reference.base64, 'base64'))
  )
    throw Error('clone_acceptance_receipt_mismatch')
}
