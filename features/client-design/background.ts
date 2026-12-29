import 'server-only'
import sharp from 'sharp'
import { z } from 'zod'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { saveClientAsset } from './assets'
import { stealEmailDesignSkill } from './skill-review'
import {
  designDb,
  type ClientDesignDb,
  type DesignActor,
  type DesignJob
} from './store'

const aspect = z.enum(['1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16'])
const digest = z.string().regex(/^[0-9a-f]{64}$/)
export const backgroundOptions = {
  prompt: z.string().trim().min(24).max(1600),
  aspect_ratio: aspect,
  // Only for a job that runs the installed skill.
  skill_entry_sha256: digest.optional(),
  skill_revision: digest.optional()
}

export async function canGenerateClientBackground(
  db: ClientDesignDb,
  tenantId: string
) {
  if (!process.env.GEMINI_API_KEY?.trim()) return false
  if (
    (process.env.GROS_CLIENT_DESIGN_GEMINI_TENANTS ?? '')
      .split(',')
      .some((entry) => entry.trim() === tenantId)
  )
    return true

  const { data, error } = await designDb(db)
    .from('client_design_gemini_backgrounds')
    .select('tenant_id')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  return !error && data?.tenant_id === tenantId
}

export function requireImageSkill(
  job: DesignJob,
  input: { skill_entry_sha256?: string; skill_revision?: string }
) {
  // A flow email has its own playbook and no skill (FLOW-DESIGN-001).
  if (job.playbook?.flow_design) return
  if (
    job.playbook?.skill_pack !== stealEmailDesignSkill.prompt_pack_sha256 ||
    input.skill_entry_sha256 !== stealEmailDesignSkill.entry_sha256 ||
    input.skill_revision !== stealEmailDesignSkill.prompt_pack_sha256
  )
    throw new Error(
      'Load the installed Steal email design skill before generating artwork.'
    )
}

export async function generateClientBackground(
  db: ClientDesignDb,
  actor: DesignActor,
  job: DesignJob,
  origin: string,
  input: z.infer<z.ZodObject<typeof backgroundOptions>>
) {
  if (!(await canGenerateClientBackground(db, actor.tenant_id)))
    throw new Error(
      'GROS Gemini image generation is unavailable for this workspace.'
    )
  requireImageSkill(job, input)
  const [wide, tall] = input.aspect_ratio.split(':').map(Number)
  const width = 750
  const height = Math.round((width * tall!) / wide!)
  // A saved asset returns immediately. The atomic usage reservation admits
  // only one dispatch for this job even on concurrent or interrupted calls.
  return saveClientAsset(db, actor, job, origin, {
    url: `${origin}/api/client-design/generated-background/${job.id}`,
    role: 'generated',
    read: async () => {
      const { generateV9Image } =
        await import('@/features/email-replica/v9/nano-banana')
      const result = await generateV9Image(
        {
          tenant: actor.tenant_id,
          group: { kind: 'reference-email', id: job.campaign_id },
          reconcileUnreportedUsage: true,
          operationId: `ai:client-design:gemini-background:${job.id}`,
          art: {
            slot_id: 'hero-background',
            mode: 'generate',
            reference_photo_ids: [],
            aspect_ratio: input.aspect_ratio,
            prompt:
              input.prompt +
              '\nMake the decorative background only. Exclude people, products, packaging, words, numbers and logos. Leave open space for live HTML text.',
            safe_area: 'Open area for live HTML text',
            subject_size: 'Background texture only',
            label_text: [],
            must_not: ['Lettering', 'Logos', 'Products', 'People'],
            check_after: [
              'The text area is clear',
              'Artwork contains no lettering or packaging'
            ],
            crop_plan: {
              slot_box_px: { w: width, h: height },
              zoom: 1,
              focal_point: { x: 0.5, y: 0.5 },
              fade_edge: null,
              note: ''
            }
          },
          owned: new Map()
        },
        {
          ledger: new SupabaseBudgetLedger(db),
          fetch: (url, options) =>
            fetch(url, {
              ...options,
              signal: AbortSignal.any([
                AbortSignal.timeout(95_000),
                ...(options?.signal ? [options.signal] : [])
              ])
            })
        }
      )
      return sharp(Buffer.from(result.image.base64, 'base64'), {
        limitInputPixels: 32_000_000
      })
        .resize({
          width: 1200,
          height: 1500,
          fit: 'inside',
          withoutEnlargement: true
        })
        .jpeg({ quality: 86 })
        .toBuffer()
    }
  })
}
