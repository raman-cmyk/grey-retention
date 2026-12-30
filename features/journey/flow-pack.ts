import 'server-only'
import { z } from 'zod'
import { designPack } from '@/features/design-packs/data'
import type { DesignPack } from '@/features/design-packs/model'
import {
  designDb,
  type ClientDesignDb,
  type DesignJob
} from '@/features/client-design/store'
import { creativeIn } from '@/features/client-design/email-fonts'
import { campaignTable } from '@/features/email-replica/campaign-store'
import { chosenPack } from './pack-store'
import type { PackKey } from './packs'
import {
  flowStepOf,
  pickAddedLook,
  pickLooks,
  planOf,
  type FlowStep
} from './recipes'
import { minutesOf } from './times'

/**
 * FLOW-DESIGN-001: the look a flow email is designed in, kept with the claim:
 * a simple style, or a pack of real emails and the one closest to this email.
 */
export type FlowPack = { style: PackKey } | { id: string; email: string }

/** What get_job says about a pack of real emails. */
export type PackBrief = {
  kind: 'emails'
  name: string
  closest_email_id: string
  emails: { id: string; title: string; type: string; place: string }[]
}

const madeEmail = z.object({
  subject: z.string(),
  preview: z.string(),
  html: z.string().min(1)
})
export type FlowEmail = {
  campaign: string
  position: number
  /** After the start: the order the reader gets them in. */
  minutes: number
  subject: string
  preview: string
  /** Its fonts beside the store's: the flow keeps them (FLOW-FONTS-001). */
  fonts: string[]
}

/** The emails of this flow that already have a design. */
export async function madeFlowEmails(
  db: ClientDesignDb,
  tenant: string,
  flow: string
): Promise<FlowEmail[]> {
  const read = await campaignTable(db)
    .select('id,draft,checkpoint')
    .eq('tenant_id', tenant)
    .eq('checkpoint->journeyFlow->>flow', flow)
  if (read.error)
    throw new Error('The other emails of this flow could not be read.')
  return read.data.flatMap(({ id, draft, checkpoint }) => {
    const email = madeEmail.safeParse(draft).data
    const step = flowStepOf(checkpoint)
    return email && step
      ? [
          {
            campaign: id,
            position: step.position,
            minutes: minutesOf(step),
            subject: email.subject,
            preview: email.preview,
            fonts: creativeIn(email.html)
          }
        ]
      : []
  })
}

/** The creative fonts of the flow's other emails, its first email first. */
export const keptFonts = (
  made: readonly FlowEmail[],
  campaign: string,
  step: Pick<FlowStep, 'removed'>,
  store: readonly string[]
) => [
  ...new Set(
    made
      .filter(
        (email) =>
          email.campaign !== campaign && !step.removed?.includes(email.position)
      )
      .toSorted((a, b) => a.position - b.position)
      .flatMap((email) => email.fonts)
      .filter(
        (name) => !store.some((f) => f.toLowerCase() === name.toLowerCase())
      )
  )
]

/** The pack's email closest to this one: the one Build chose, if it has it. */
function closest(pack: DesignPack, step: FlowStep, reference: string) {
  if (pack.emails.some(({ id }) => id === reference)) return reference
  const plan = planOf(step)
  const looks = pickLooks(
    step.kind,
    pack.emails,
    plan.filter((m) => m.email !== null).length
  )
  // One the owner added is in no plan (FLOW-121).
  if (step.added) return pickAddedLook(step.kind, pack.emails, looks ?? [])
  return looks?.[plan[step.position - 1]?.email ?? 0] ?? null
}
const packWith = (
  pack: DesignPack | null,
  step: FlowStep,
  reference: string
): FlowPack | null => {
  const email = pack && closest(pack, step, reference)
  return email ? { id: pack.id, email } : null
}

/**
 * The look for this claim. Until an email of the flow is made, it is the
 * pack the owner has chosen now. After that every email keeps the look the
 * flow was started in, whatever is chosen later.
 */
export async function flowPackFor(
  db: ClientDesignDb,
  tenant: string,
  campaign: { id: string; reference_id: string },
  step: FlowStep
): Promise<FlowPack | null> {
  // One taken out of the flow no longer sets its look (FLOW-121).
  const made = (await madeFlowEmails(db, tenant, step.flow)).filter(
    (email) =>
      email.campaign === campaign.id || !step.removed?.includes(email.position)
  )
  if (made.length) {
    const jobs = await designDb(db)
      .from('client_design_jobs')
      .select('campaign_id,playbook')
      .eq('tenant_id', tenant)
      .in(
        'campaign_id',
        made.map((email) => email.campaign)
      )
    if (jobs.error) throw new Error('The look of this flow could not be read.')
    const packs = new Map(
      (jobs.data as Pick<DesignJob, 'campaign_id' | 'playbook'>[]).map(
        (job) => [job.campaign_id, job.playbook?.flow_pack]
      )
    )
    // This email's own look first, then that of the flow's first email. One
    // made without a pack has none to keep, so the owner's choice counts.
    const used = [
      campaign.id,
      ...made
        .toSorted((a, b) => a.position - b.position)
        .map((email) => email.campaign)
    ].flatMap((id) => packs.get(id) ?? [])[0]
    if (used && 'style' in used) return used
    const kept =
      used &&
      packWith(await designPack(db, used.id), step, campaign.reference_id)
    if (kept) return kept
    // Its emails were made before the look was kept with the claim.
    if (step.pack) return { style: step.pack }
  }
  const choice = await chosenPack(db, tenant)
  if (choice.failed)
    throw new Error(
      'GROS could not read the store’s design pack. Claim the job again.'
    )
  if (choice.pack) return { style: choice.pack.key }
  return packWith(choice.designs, step, campaign.reference_id)
}

/** The pack of real emails of a claim, for get_job and open_pack_email. */
export async function readFlowPack(
  db: ClientDesignDb,
  pack: FlowPack | null | undefined
): Promise<PackBrief | null> {
  if (!pack || !('id' in pack)) return null
  const read = await designPack(db, pack.id)
  if (!read) throw new Error('The design pack of this flow could not be read.')
  return {
    kind: 'emails',
    name: read.name,
    closest_email_id: pack.email,
    emails: read.emails.map((email) => ({
      id: email.id,
      title: email.title,
      type: email.emailType,
      place: email.role
    }))
  }
}
