import { anglesSummary } from '@/features/angles/page-model'
import { readBrandTone } from '@/features/brand-tone/store'
import { readUndoable } from '@/features/brand-undo/read'
import { readOwnerRules } from '@/features/brand-rules/store'
import { createClient } from '@/lib/supabase/server'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { needsPage } from '@/features/needs/page-read'
import { offersView } from '@/features/offers/page'
import { BrandExtraLook } from './extra'
import { brandPage } from './page-model'
import { BrandScreen } from './screen'
import { sectionSpec } from './sections'
import type { BrandPart } from './tabs'

/** The owner's do's and don'ts; null when they could not be read. */
async function rulesFor(tenantId: string) {
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo') return []
  return readOwnerRules(db, tenantId).catch(() => null)
}

/** The tone sliders and what he can undo, on the parts that show them. */
async function ownChoices(part: BrandPart, tenantId: string, owner: boolean) {
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo') return { tone: null, undo: [] }
  const [tone, undo] = await Promise.all([
    part === 'voice' ? readBrandTone(db, tenantId).catch(() => null) : null,
    owner && ['voice', 'about', 'look'].includes(part)
      ? readUndoable(db, tenantId)
      : []
  ])
  return { tone, undo }
}

/**
 * One part of Brand, read for the member who opened it (UI-BRAND-8). Each
 * part reads only what it shows; the menu's needs are read for all of them.
 */
export async function BrandPartPage({
  part,
  edit
}: {
  part: Exclude<BrandPart, 'angles'>
  /** `?edit=`: a card already open to change. */
  edit?: string | string[]
}) {
  const context = await requireRequestContext('client')
  const role = context.tenantRole === 'admin' ? 'admin' : context.tenantRole
  const owner = context.tenantRole === 'owner'
  const [view, needs, offers, angles, rules, own] = await Promise.all([
    brandPage(),
    needsPage(context.tenantId).catch(() => null),
    part === 'offers' ? offersView(context).catch(() => null) : null,
    part === 'overview' ? anglesSummary().catch(() => null) : null,
    part === 'rules' ? rulesFor(context.tenantId) : null,
    ownChoices(part, context.tenantId, owner)
  ])
  return (
    <BrandScreen
      view={view}
      part={part}
      offers={offers}
      rules={rules}
      editing={edit === '1'}
      editSection={
        typeof edit === 'string' ? (sectionSpec(edit)?.key ?? null) : null
      }
      angles={angles}
      needs={needs}
      tone={own.tone}
      undo={own.undo}
      needsRole={role === 'owner' || role === 'admin' ? role : 'staff'}
      extraLook={
        part === 'footer' ? (
          <BrandExtraLook tenantId={context.tenantId} owner={owner} />
        ) : null
      }
    />
  )
}
