import 'server-only'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import {
  emailName,
  shownOffer,
  type PlannedEmail
} from '@/features/email-build/build'
import type { Store } from '@/features/email-build/ports'
import type { StepResult } from '@/features/email-build/steps'
import { requestNativeDesign } from './prepare'
const savedSchema = z.object({
  sections: z.object({ sendAt: z.string(), rules: z.unknown() }),
  copy: z.object({
    draft: z.object({
      subject: z.string(),
      preheader: z.string(),
      productIds: z.array(z.string()),
      code: z.string().nullable(),
      blocks: z.array(z.record(z.string(), z.unknown()))
    }),
    changes: z.array(z.string()),
    written: z.boolean().optional()
  })
})
/** One waiting design step, using the same queue as reference cloning and chat. */
export async function runFigmaPlannedDesign(
  db: SupabaseClient<Database>,
  build: { id: string; tenant_id: string },
  input: { planned: PlannedEmail; store: Store; progress: unknown }
): Promise<StepResult> {
  const saved = savedSchema.parse(input.progress)
  const owner = await db
    .from('email_builds')
    .select('created_by,reference_id,upload_id')
    .eq('id', build.id)
    .eq('tenant_id', build.tenant_id)
    .maybeSingle()
  if (owner.error || !owner.data)
    throw new Error('The planned design is no longer available.')
  const strings = (keys: string[]) =>
    saved.copy.draft.blocks.flatMap((b) =>
      keys.flatMap((k) => (typeof b[k] === 'string' ? [b[k] as string] : []))
    )
  const headline = strings(['headline', 'heading']).slice(0, 3),
    body = strings(['body', 'text', 'sub']).slice(0, 2),
    button = strings(['cta']).slice(0, 1)
  const result = await requestNativeDesign(
    db,
    {
      tenantId: build.tenant_id,
      actorId: owner.data.created_by,
      kind: 'email_build',
      id: build.id,
      revision: 1
    },
    {
      referenceId: owner.data.reference_id ?? undefined,
      uploadId: owner.data.upload_id ?? undefined,
      subject: saved.copy.draft.subject,
      preview: saved.copy.draft.preheader,
      productIds: saved.copy.draft.productIds,
      blocks: saved.copy.draft.blocks,
      sendAt: saved.sections.sendAt,
      offerCode: saved.copy.draft.code ?? undefined,
      ...(headline.length && body.length && button.length
        ? { copy: { headline, body, button } }
        : {})
    }
  )
  if (result.kind === 'waiting')
    return {
      ok: true,
      waiting: 'design',
      work: { figmaJob: result.job },
      seconds: 60
    }
  if (result.kind === 'blocked') throw new Error(result.message)
  return {
    ok: true,
    done: 'design',
    email: {
      sample: false,
      ai: saved.copy.written === true,
      name: emailName(input.planned),
      subject: result.result.draft.subject,
      preheader: result.result.draft.preview,
      html: result.result.draft.html,
      approach: 'A',
      copy: saved.copy.written ? 'written' : 'plain',
      plannedSendAt: saved.sections.sendAt,
      audienceId: input.planned.audience.id,
      productIds: saved.copy.draft.productIds,
      code: saved.copy.draft.code,
      offer: shownOffer(
        saved.copy.draft.code,
        saved.sections.rules as Parameters<typeof shownOffer>[1]
      ),
      changes: saved.copy.changes
    }
  }
}
