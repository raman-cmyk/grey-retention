'use server'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { chosenPack } from '@/features/journey/pack-store'
import { readCatalogReference } from '@/features/admin-email-catalog/references'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import type { SequenceDesigns } from './design-model'
import { searchLikeDesigns } from './design-search'
import { findPlaybook } from './playbooks'

/**
 * CAMP-SEQ-PLAN-001: the designs a sequence can follow. Emails like it from
 * the brands he follows, brands in his niche and the email library, plus the
 * emails of the design pack he chose. Every one is allowed again when the
 * setup is saved.
 */
export async function sequenceDesigns(
  input: unknown
): Promise<SequenceDesigns> {
  const context = await requireRequestContext('client')
  const playbook = findPlaybook(z.string().max(80).catch('').parse(input))
  if (!playbook) return { found: [], pack: null }
  const [found, pack] = await Promise.all([
    searchLikeDesigns([playbook.name, ...(playbook.keywords ?? [])].join(', ')),
    packDesigns(context.tenantId).catch(() => null)
  ])
  return { found: found.items, pack }
}

async function packDesigns(tenantId: string): Promise<SequenceDesigns['pack']> {
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo') return null
  const { designs } = await chosenPack(db, tenantId)
  // An email whose niche is unknown can't be the design of a campaign.
  const known = designs?.emails.filter((email) => email.forCampaign) ?? []
  // An uploaded HTML file that can't be read would stop the whole setup.
  const service = createServiceClient()
  const readable = await Promise.all(
    known.map(
      async ({ id, htmlPreview }) =>
        !htmlPreview ||
        (!!service &&
          !!(await readCatalogReference(service, tenantId, id).catch(
            () => null
          )))
    )
  )
  const emails = known.filter((_, i) => readable[i])
  return designs && emails.length
    ? {
        name: designs.name,
        emails: emails.map(
          ({ id, title, thumb, htmlPreview, emailType, role, quality }) => ({
            id,
            title,
            thumb,
            htmlPreview,
            about: `${title} ${emailType} ${role}`.replace(/[_-]/g, ' '),
            quality
          })
        )
      }
    : null
}
