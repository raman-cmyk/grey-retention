import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { runAgent, type AiCall, type RunLog } from '@/features/agents/runtime'
import type { MemoryStore } from '@/features/agents/memory'
import type { DesignReasoning } from '@/features/ai/design-models'
import { readPhotoTags } from '@/features/photo-tags/store'
import { designPhotos } from '@/features/photo-tags/tags'
import { referenceDesignBudgetGroup } from './budget'
import type { DesignCapture } from './capture'
import type { AiImage } from '@/lib/providers/contracts'
import type { ReplicaOutput } from './contracts'
import {
  designInspectorAgent,
  inspectionIssues,
  type InspectorInput
} from './inspector'

export type PhoneInspection =
  | { state: 'passed' | 'needs_correction'; issues: string[] }
  | { state: 'unscored'; reason: string; issues: [] }

/**
 * PHOTO-TAG-001: one look at the finished phone version by the design
 * inspector, on the design's own AI allowance. Never throws: anything that
 * stops it leaves the design unscored (the code checks still ran), and an
 * unknown model result is never repeated.
 */
export async function inspectPhone(
  db: SupabaseClient<Database>,
  design: {
    tenantId: string
    id: string
    revision: number
    attempt: number
    html: string
    brand: string
    candidate: ReplicaOutput | null
    /** DES-V2-001: the reference picture, for the side-by-side compare. */
    reference?: AiImage | null
  },
  phone: DesignCapture,
  ctx: {
    ai: AiCall
    memory: MemoryStore
    log: RunLog
    reasoning: DesignReasoning
  }
): Promise<PhoneInspection> {
  const unscored = (reason: string): PhoneInspection => ({
    state: 'unscored',
    reason,
    issues: []
  })
  try {
    const group = referenceDesignBudgetGroup(`${design.id}:${design.revision}`)
    if (!group) return unscored('The design identity could not be verified.')
    const tiles = phone.tiles ?? []
    if (!tiles.length) return unscored('The phone preview had no slices.')
    const tags = await readPhotoTags(db, design.tenantId).catch(() => [])
    const placed = designPhotos(tags, []).filter(
      (p) =>
        design.html.includes(p.url) ||
        design.html.includes(p.url.replaceAll('&', '&amp;'))
    )
    const purpose = new Map(
      (design.candidate?.sections ?? []).map((s) => [s.ordinal, s.purpose])
    )
    const input: InspectorInput = {
      tiles: tiles.map((t) => ({
        mediaType: 'image/jpeg',
        base64: Buffer.from(t.bytes).toString('base64')
      })),
      slices: tiles.map((t) => ({ from: t.y, to: t.y + t.height })),
      sections: (phone.sections ?? []).map((s) => ({
        section: s.ordinal,
        purpose: purpose.get(s.ordinal) ?? '',
        from: s.y,
        to: s.y + s.height
      })),
      photos: placed.slice(0, 20).map((p) => ({
        kind: p.kind,
        text: p.text,
        crop: p.crop,
        about: p.about
      })),
      brand: design.brand,
      reference: design.reference ?? null
    }
    const result = await runAgent(designInspectorAgent, input, {
      tenantId: design.tenantId,
      industry: null,
      callerKey: `inspect:${design.id}:${design.revision}:${design.attempt}`,
      memory: ctx.memory,
      log: ctx.log,
      ai: (call) =>
        ctx.ai({
          ...call,
          budgetGroup: group,
          request: { ...call.request, reasoningEffort: ctx.reasoning }
        }),
      purpose: 'review'
    })
    if (!result.ok)
      return unscored(
        result.code === 'cap_reached'
          ? 'This design reached its AI limit, or your GROS credits ran out, before the inspection.'
          : 'The design inspector did not answer.'
      )
    const issues = inspectionIssues(result.output).slice(0, 6)
    return { state: issues.length ? 'needs_correction' : 'passed', issues }
  } catch {
    return unscored('The design inspector could not run.')
  }
}
