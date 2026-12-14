import 'server-only'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { createClient } from '@/lib/supabase/server'
import { buildPopup } from './build'
import { sendsCodeByEmail, showsSuccessCode } from './content'
import {
  approvedCodes,
  readBrandInputs,
  readBrandPopup,
  readPopupAlerts,
  readPopupTests,
  untyped,
  type PopupStatus
} from './data'
import { appOrigin } from './page-model'
import { liftWords, testingWords } from './experiment'
import { preflight } from './preflight-server'
import { autoFill, readyChecklist, type ReadyItem } from './ready'
import {
  embedSnippet,
  ensureStoreEmbed,
  installSteps,
  readStoreEmbed
} from './store-embed'
import { readWelcome } from './welcome-server'

/**
 * POP-AUTO-101: what the "Ready to go live" screen shows, read with the
 * member's own client (the row rules decide what they see). The preview is
 * the popup as it will go live, with what GROS fills by itself already in.
 */

export type ReadyStep = 'teaser' | 'game' | 'ask' | 'signup' | 'success'

export type ReadyView = {
  popup: {
    id: string
    name: string
    status: PopupStatus
    revision: number
    publishedRevision: number | null
  }
  /** The popup's frame document, as it will go live. */
  document: string
  /** The steps a visitor sees, in order. */
  steps: ReadyStep[]
  teaser: {
    label: string
    primary: string
    onPrimary: string
    position: 'bottom_left' | 'bottom_right'
    shape: 'pill' | 'rectangle'
  } | null
  /** The code a preview sign-up shows on screen (only when shown there). */
  code: string | null
  items: ReadyItem[]
  /** The other popup live on this store now, by name. */
  otherLive: string | null
  /** POP-AUTO-104: what needs the owner now (open alerts). */
  alerts: { kind: string; message: string }[]
  /** POP-AUTO-103: what GROS is testing now and what it learned. */
  optimizing: {
    testing: string | null
    lift: string | null
    history: {
      status: 'won' | 'lost' | 'stopped'
      summary: string
      lift: number | null
      reason: string
      endedAt: string
    }[]
  }
  /** The store's one embed line and whether its website has loaded it. */
  install: {
    snippet: string | null
    steps: string[]
    message: string | null
    seenAt: string | null
    origin: string | null
  }
  canEdit: boolean
}

export async function readyPage(
  context: ClientRequestContext,
  id: string
): Promise<ReadyView | null> {
  const client = await createClient()
  if (!client) throw new Error('No database client')
  const found = await readBrandPopup(client, context.tenantId, id)
  if (!found?.version) return null
  const { popup, version } = found
  const [inputs, offers, others] = await Promise.all([
    readBrandInputs(client, context.tenantId, context),
    approvedCodes(client, context.tenantId),
    untyped(client)
      .from('brand_popups')
      .select('id,name')
      .eq('tenant_id', context.tenantId)
      .eq('status', 'published')
      .neq('id', popup.id)
      .limit(1)
  ])
  const input = {
    popupId: popup.id,
    template: version.compiled,
    content: popup.content,
    codes: offers.codes,
    maxDiscountPercent: offers.maxDiscountPercent,
    lists: inputs.lists,
    listsAreSample: inputs.listsAreSample,
    listsError: inputs.listsError,
    domain: inputs.domain,
    privacyUrl: inputs.privacyUrl,
    photos: inputs.photos
  }
  const fill = autoFill(input)
  const content = fill.content
  // The automatic checks and the welcome email (POP-AUTO-102), read now.
  const canEdit =
    context.tenantRole === 'owner' || context.tenantRole === 'admin'
  const [checks, welcome, embed, origin, tests, alerts] = await Promise.all([
    preflight(content),
    sendsCodeByEmail(content) && content.list && !inputs.listsAreSample
      ? readWelcome(client, context.tenantId, content.list.id)
      : null,
    // Only an owner or admin makes the store's line; staff read it.
    (canEdit
      ? ensureStoreEmbed(client, context.tenantId)
      : readStoreEmbed(client, context.tenantId)
    ).catch(() => null),
    appOrigin(),
    readPopupTests(client, context.tenantId),
    readPopupAlerts(client, context.tenantId, popup.id)
  ])
  const own = tests.get(popup.id)
  const snippet = embed ? embedSnippet(origin, embed.publicId) : null
  const guide = snippet ? installSteps(snippet, inputs.domain) : null
  const seenAt = embed?.installedSeenAt ?? popup.installedSeenAt
  const document = buildPopup(version.compiled, content, {
    brandName: inputs.brandName,
    mode: 'preview'
  }).document
  const reveal = version.compiled.interaction.kind === 'reveal'
  const teaser =
    content.display.teaser && content.values.teaserLabel
      ? {
          label: content.values.teaserLabel,
          primary: content.values.primary,
          onPrimary: content.values.onPrimary,
          position: content.display.teaserPosition ?? 'bottom_left',
          shape: content.display.teaserShape ?? 'pill'
        }
      : null
  const steps: ReadyStep[] = [
    ...(teaser ? (['teaser'] as const) : []),
    ...(reveal ? (['game'] as const) : []),
    ...(content.questions.length ? (['ask'] as const) : []),
    'signup',
    'success'
  ]
  const other = others.error ? null : others.data?.[0]
  return {
    popup: {
      id: popup.id,
      name: popup.name,
      status: popup.status,
      revision: popup.revision,
      publishedRevision: popup.publishedRevision
    },
    document,
    steps,
    teaser,
    code:
      showsSuccessCode(content) && content.offer.mode === 'code'
        ? content.offer.code
        : null,
    items: readyChecklist({ ...input, preflight: checks, welcome }, fill),
    otherLive: other ? String(other.name) : null,
    alerts: alerts.map((a) => ({ kind: a.kind, message: a.message })),
    optimizing: {
      testing:
        popup.status === 'published' && own?.running
          ? testingWords(own.running)
          : null,
      lift: own ? liftWords(own.lifts) : null,
      history: (own?.history ?? []).slice(0, 5).map((h) => ({
        status: h.status,
        summary: h.summary,
        lift: h.lift,
        reason: h.reason,
        endedAt: h.endedAt
      }))
    },
    install: {
      snippet,
      steps: guide?.steps ?? [],
      message: guide?.message ?? null,
      seenAt,
      origin: embed?.installedSeenAt
        ? embed.installedOrigin
        : popup.installedSeenAt
          ? popup.installedOrigin
          : null
    },
    canEdit
  }
}
