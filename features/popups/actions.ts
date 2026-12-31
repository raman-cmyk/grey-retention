'use server'

import { audienceKeys, shownToNobody, type Audience } from './audience'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { getServerEnvironment } from '@/lib/env/server'
import {
  klaviyoFormsOn,
  pushPopupForm,
  recordFormSync,
  takePopupFormOffline
} from './klaviyo-forms'
import { neverDiscountWords, readShopperOffers } from '@/features/offers/plan'
import { logger } from '@/lib/logger'
import { createClient } from '@/lib/supabase/server'
import {
  asksFirst,
  generateContent,
  keepPhotoWhileChecking,
  resetChanges
} from './brand-values'
import { buildPopup, publishBlockers, publishPayload } from './build'
import {
  COMPILER_VERSION,
  compileTemplate,
  parseSchema,
  suggestSchema,
  type TemplateSchema
} from './compile'
import { parseContent, type PopupList } from './content'
import {
  approvedCodes,
  approvedCodesOrNull,
  readBrandInputs,
  readBrandPopup,
  storeImages,
  readPublishedTemplate,
  readTemplate,
  untyped
} from './data'
import { templateReference } from './reference'
import { autoName, popupKind } from './autosetup'
import { ensureSignupList } from './go-live-server'
import { freshPhotos } from './photo-now'
import { preflight } from './preflight-server'
import { preflightStops } from './ready'
import { givenOffers } from './monitor'
import { ensureStoreEmbed, readStoreEmbed } from './store-embed'
import { welcomeSendsCode, withDelivery } from './welcome-email'
import {
  ensureWelcomeFlow,
  readWelcome,
  retireUnusedWelcomeFlows,
  turnOnWelcome
} from './welcome-server'
import { offerCode, offerLabel, sendsCodeByEmail } from './content'
import {
  approvedOfferIds,
  codeOffer,
  groupsBeside,
  liveAsSaved,
  lostNewVisitorOffer,
  offerIdOf,
  popupOffer,
  shopperOffer
} from './offer-pick'
import { autoFill, needsDiscount } from './ready'
import { hasErrors, type Issue } from './issues'
import { safeImageUrl, slotLabels, type SlotKey } from './slots'
import { cleanPhoto, photoFocus } from './photo-check'
import { knownBadPhoto, withPhoto } from './photo-pick'

/**
 * POP-001: every change to the popup library. Admin actions require a
 * platform admin (and the database checks again, `private.is_operator`);
 * brand actions require the workspace's owner or admin role (and the
 * database checks again, `private.require_popup_editor`). Every argument
 * is validated here: a server action is a public endpoint.
 */

export type ActionAnswer = { error?: string; message?: string }

type DbError = { code?: string; message?: string } | null

function explain(error: DbError, fallback: string): string {
  if (!error) return fallback
  if (error.code === 'PT409' || error.code === '23514')
    return error.message ?? fallback
  if (error.code === '42501') return 'You do not have permission to do that.'
  if (error.code === 'P0002') return 'It no longer exists. Reload the page.'
  return fallback
}

async function adminDb() {
  await requireRequestContext('admin')
  const db = await createClient()
  if (!db || getServerEnvironment().AUTH_MODE === 'demo') return null
  return db
}

async function editorSession() {
  const context = await requireRequestContext('client')
  if (!['owner', 'admin'].includes(context.tenantRole))
    return { error: 'Only the owner or an admin can change popups.' } as const
  const db = await createClient()
  if (!db || getServerEnvironment().AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' } as const
  return { context, db } as const
}

const uuid = z.uuid()

// ------------------------------------------------------------------ admin

const metaSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, 'Give the template a title of at least 2 characters')
    .max(80),
  description: z.string().trim().max(400),
  category: z.string().trim().min(1, 'Choose a category').max(40),
  tags: z.array(z.string().trim().min(1).max(30)).max(10),
  coverUrl: z
    .string()
    .trim()
    .max(600)
    .refine(
      (v) => v === '' || /^https:\/\/[^\s"'<>]+$/.test(v),
      'The cover must be an https:// picture address'
    )
})
export type TemplateMeta = z.infer<typeof metaSchema>

const sourceSchema = z.object({
  html: z.string().max(200_000, 'The HTML is longer than 200,000 characters'),
  css: z.string().max(200_000, 'The CSS is longer than 200,000 characters'),
  schema: z.unknown()
})

export type CheckAnswer = {
  issues: Issue[]
  schema: TemplateSchema
  suggested: TemplateSchema
  detected: { colors: { literal: string; count: number }[]; classes: string[] }
  interaction: string
  boundSlots: string[]
  preview: string
  reference?: string
}

/** "Check and preview": compiles without saving, for the admin's editor. */
export async function checkTemplate(input: {
  html: string
  css: string
  schema: unknown | null
  questions?: boolean
}): Promise<CheckAnswer | ActionAnswer> {
  await requireRequestContext('admin')
  const parsed = sourceSchema.safeParse(input)
  if (!parsed.success)
    return {
      error: parsed.error.issues[0]?.message ?? 'Check the HTML and CSS'
    }
  const first = compileTemplate({
    html: parsed.data.html,
    css: parsed.data.css
  })
  const suggested = suggestSchema(first.compiled)
  const schema =
    parsed.data.schema == null ? suggested : parseSchema(parsed.data.schema)
  const { compiled, issues } = compileTemplate({
    html: parsed.data.html,
    css: parsed.data.css,
    schema
  })
  const { content: sample } = generateContent(
    compiled,
    {
      brandName: 'Sample brand',
      domain: null,
      logo: null,
      colors: [],
      fonts: [],
      photos: [],
      codes: [
        {
          id: '00000000-0000-4000-8000-000000000000',
          code: 'SAMPLE10',
          percent: 10
        }
      ],
      maxDiscountPercent: 10,
      lists: []
    },
    { askFirst: input.questions === true }
  )
  const { document } = buildPopup(compiled, sample, {
    brandName: 'Sample brand',
    mode: 'preview'
  })
  return {
    issues,
    schema,
    suggested,
    detected: compiled.detected,
    interaction:
      compiled.interaction.kind === 'reveal'
        ? `Card reveal: ${compiled.interaction.cards} cards, ${compiled.interaction.picks} picks`
        : 'No game: the signup form shows straight away',
    boundSlots: compiled.boundSlots.map((s) => slotLabels[s]),
    preview: document,
    reference: templateReference(parsed.data.html, parsed.data.css, {
      questions: input.questions === true
    })
  }
}

/** Saves a new version (and a new template when `templateId` is empty). */
export async function saveTemplate(input: {
  templateId: string | null
  meta: TemplateMeta
  html: string
  css: string
  schema: unknown
  note: string
  publish?: boolean
}): Promise<ActionAnswer> {
  const db = await adminDb()
  if (!db) return { error: 'Please sign in again.' }
  const publish = z.boolean().safeParse(input.publish ?? false)
  if (!publish.success) return { error: 'Choose save draft or add to library.' }
  const meta = metaSchema.safeParse(input.meta)
  if (!meta.success)
    return { error: meta.error.issues[0]?.message ?? 'Check the details' }
  const source = sourceSchema.safeParse(input)
  if (!source.success)
    return {
      error: source.error.issues[0]?.message ?? 'Check the HTML and CSS'
    }
  if (input.templateId !== null && !uuid.safeParse(input.templateId).success)
    return { error: 'Reload the page and try again.' }
  const schema = parseSchema(source.data.schema)
  const { compiled, issues } = compileTemplate({
    html: source.data.html,
    css: source.data.css,
    schema
  })
  if (hasErrors(issues))
    return { error: 'Fix the errors listed under Check before saving.' }
  const { data, error } = await untyped(db).rpc(
    publish.data ? 'save_popup_template_to_library' : 'save_popup_template',
    {
      template: input.templateId,
      meta: meta.data,
      source_html: source.data.html,
      source_css: source.data.css,
      schema,
      compiled,
      compiler_version: COMPILER_VERSION,
      issues,
      note: String(input.note ?? '').slice(0, 300)
    }
  )
  if (error)
    return {
      error: explain(
        error,
        'The template could not be saved. Nothing was changed.'
      )
    }
  const saved = data as { id: string; version: number }
  revalidatePath('/admin/popups')
  revalidatePath('/popups')
  redirect(`/admin/popups/${saved.id}?saved=${saved.version}`)
}

export async function updateTemplateDetails(
  templateId: string,
  input: TemplateMeta
): Promise<ActionAnswer> {
  const db = await adminDb()
  if (!db) return { error: 'Please sign in again.' }
  const meta = metaSchema.safeParse(input)
  if (!meta.success || !uuid.safeParse(templateId).success)
    return { error: meta.error?.issues[0]?.message ?? 'Check the details' }
  const { error } = await untyped(db).rpc('update_popup_template_details', {
    template: templateId,
    meta: meta.data
  })
  if (error) return { error: explain(error, 'The details could not be saved.') }
  revalidatePath(`/admin/popups/${templateId}`)
  return { message: 'Details saved' }
}

const templateActions = z.enum(['publish', 'unpublish', 'archive', 'restore'])

export async function setTemplateStatus(
  templateId: string,
  action: string,
  version: number | null
): Promise<ActionAnswer> {
  const db = await adminDb()
  if (!db) return { error: 'Please sign in again.' }
  const a = templateActions.safeParse(action)
  if (!a.success || !uuid.safeParse(templateId).success)
    return { error: 'Reload the page and try again.' }
  if (a.data === 'publish') {
    const found = await readTemplate(db, templateId)
    const v = found?.versions.find((x) => x.version === version)
    if (!v) return { error: 'Pick a saved version to publish.' }
    if (hasErrors(v.issues))
      return { error: 'This version has errors and cannot be published.' }
  }
  const { error } = await untyped(db).rpc('set_popup_template_status', {
    template: templateId,
    action: a.data,
    version: a.data === 'publish' ? version : null
  })
  if (error)
    return { error: explain(error, 'The status could not be changed.') }
  revalidatePath('/admin/popups')
  revalidatePath(`/admin/popups/${templateId}`)
  const words = {
    publish: `Version ${version} is published. Brand owners can now use it.`,
    unpublish:
      'Unpublished. Brand owners no longer see it; their popups keep working.',
    archive:
      'Archived. Brand owners no longer see it; their popups keep working.',
    restore: 'Restored'
  }
  return { message: words[a.data] }
}

export async function duplicateTemplate(
  templateId: string
): Promise<ActionAnswer> {
  const db = await adminDb()
  if (!db) return { error: 'Please sign in again.' }
  if (!uuid.safeParse(templateId).success)
    return { error: 'Reload the page and try again.' }
  const { data, error } = await untyped(db).rpc('duplicate_popup_template', {
    template: templateId
  })
  if (error)
    return { error: explain(error, 'The template could not be copied.') }
  revalidatePath('/admin/popups')
  redirect(`/admin/popups/${String(data)}`)
}

// ------------------------------------------------------------------ brand

/** "Use this style": the brand's own draft, generated from its brand data. */
export async function chooseStyle(
  templateId: string,
  expectedVersion?: number
): Promise<ActionAnswer> {
  const session = await editorSession()
  if ('error' in session) return { error: session.error }
  if (!uuid.safeParse(templateId).success)
    return { error: 'Reload the page and try again.' }
  if (
    expectedVersion !== undefined &&
    (!Number.isInteger(expectedVersion) || expectedVersion < 1)
  )
    return { error: 'Reload the library and choose the design again.' }
  const { context, db } = session
  const chosen = await readPublishedTemplate(db, templateId).catch(() => null)
  if (!chosen)
    return { error: 'This style is no longer available. Reload the page.' }
  if (
    expectedVersion !== undefined &&
    chosen.version.version !== expectedVersion
  )
    return {
      error:
        'This popup design changed. Reload the library and choose it again.'
    }
  const [brand, usedImages] = await Promise.all([
    readBrandInputs(db, context.tenantId, context),
    storeImages(db, context.tenantId)
  ])
  // POP-IMG-101: the popup's top candidate photos are checked now (and
  // ranked for this style's picture when a vision model is set up), so it
  // gets a checked clean photo at once; otherwise a safe fallback.
  const fresh = await freshPhotos(
    context.tenantId,
    brand.photos,
    chosen.version.compiled,
    { brandName: brand.brandName, colors: brand.colors, used: usedImages }
  )
  const inputs = { ...brand, photos: fresh.photos }
  // POP-AUTO-101: GROS sets everything up: the best approved code within
  // the max discount, the main sign-up list, the website, the privacy link
  // and consent, and a name the owner recognises.
  const { content } = generateContent(chosen.version.compiled, inputs, {
    askFirst: asksFirst(chosen.template),
    codeChoice: 'best',
    usedImages: [...usedImages],
    ...(fresh.preferred ? { preferredImages: fresh.preferred } : {})
  })
  const { data, error } = await untyped(db).rpc(
    'create_brand_popup_from_version',
    {
      t: context.tenantId,
      template: templateId,
      name: autoName(
        inputs.brandName,
        // "Spin to win" says more than "Card game" once there are dozens.
        chosen.version.compiled.layout === 'split'
          ? chosen.template.title
          : popupKind(chosen.template, chosen.version.compiled),
        new Date(),
        context.timezone
      ),
      expected_version: chosen.version.version,
      content
    }
  )
  if (error)
    return {
      error: explain(
        error,
        'Your popup could not be created. Nothing was saved.'
      )
    }
  revalidatePath('/popups')
  redirect(`/popups/${String(data)}`)
}

/** The code a Klaviyo sign-up form shows; none for an offer without one. */
const formReward = ({ reward }: ReturnType<typeof publishPayload>) =>
  reward?.code ? { code: reward.code, label: reward.label ?? '' } : null

/** Checks an owner's content against what they may use: approved offers only. */
async function checkedContent(
  db: Parameters<typeof approvedCodes>[0],
  tenantId: string,
  raw: unknown
) {
  const { content, problems } = parseContent(raw)
  if (problems.length)
    return {
      error: `${fieldName(problems[0]!.field)}: ${problems[0]!.message}`
    } as const
  const approved = await approvedCodes(db, tenantId)
  const offerId = offerIdOf(content.offer)
  if (offerId !== null) {
    const code = approved.codes.find((c) => c.id === offerId)
    const other = approved.offers.find((o) => o.id === offerId)
    if (!code && !other)
      return {
        error:
          'That offer has ended, is above your limit, or does not work in your store. Choose another.'
      } as const
    // What it says always comes from the saved offer, never the browser.
    content.offer = {
      ...(code ? codeOffer(code) : shopperOffer(other!)),
      ...(content.offer.picked ? { picked: true as const } : {})
    }
  }
  // Nor does what other shoppers get: that is the owner's plan.
  const groups = groupsBeside(content.offer, approved)
  delete content.groups
  if (groups.length) content.groups = groups
  return { content } as const
}

const fieldName = (field: string) =>
  field in slotLabels
    ? slotLabels[field as SlotKey]
    : field[0]!.toUpperCase() + field.slice(1)

export async function saveBrandPopup(input: {
  id: string
  expected: number
  name: string
  content: unknown
}): Promise<ActionAnswer & { revision?: number }> {
  const session = await editorSession()
  if ('error' in session) return { error: session.error }
  const { context, db } = session
  if (!uuid.safeParse(input.id).success || !Number.isInteger(input.expected))
    return { error: 'Reload the page and try again.' }
  const name = String(input.name ?? '')
    .trim()
    .slice(0, 80)
  if (!name) return { error: 'Give the popup a name.' }
  const checked = await checkedContent(db, context.tenantId, input.content)
  if ('error' in checked) return { error: checked.error }
  const { data, error } = await untyped(db).rpc('save_brand_popup', {
    t: context.tenantId,
    popup: input.id,
    expected: input.expected,
    name,
    content: checked.content,
    version: null
  })
  if (error)
    return {
      error: explain(
        error,
        'Your changes could not be saved. Nothing was changed.'
      )
    }
  revalidatePath('/popups')
  revalidatePath(`/popups/${input.id}`)
  return { message: 'Saved', revision: Number(data) }
}

export async function publishBrandPopup(input: {
  id: string
  expected: number
}): Promise<ActionAnswer> {
  const session = await editorSession()
  if ('error' in session) return { error: session.error }
  const { context, db } = session
  if (!uuid.safeParse(input.id).success || !Number.isInteger(input.expected))
    return { error: 'Reload the page and try again.' }
  const found = await readBrandPopup(db, context.tenantId, input.id)
  if (!found?.version)
    return { error: 'This popup could not be read. Reload the page.' }
  // Popups go live from their Ready page through the GROS embed. Native
  // Klaviyo form publishing stays for the Grey team, only while the server
  // sets POPUP_KLAVIYO_FORMS=on.
  if (!klaviyoFormsOn())
    return {
      error:
        'Popups go live from their Ready to go live page. Open the popup and choose Go live.'
    }
  const { popup, version } = found
  if (popup.revision !== input.expected)
    return { error: 'Save your changes before publishing.' }
  const blockers = publishBlockers(
    version.compiled,
    popup.content,
    approvedOfferIds(await approvedCodes(db, context.tenantId))
  )
  if (blockers.length)
    return { error: blockers.map((b) => b.message).join(' ') }
  const inputs = await readBrandInputs(db, context.tenantId, context, {
    listId: popup.content.list?.id
  })
  if (inputs.listsError) return { error: inputs.listsError }
  if (inputs.listsAreSample)
    return {
      error:
        'Connect Klaviyo and load your real sign-up lists before publishing.'
    }
  if (!inputs.lists.some((list) => list.id === popup.content.list?.id))
    return {
      error: 'Choose a current list from your connected Klaviyo account.'
    }
  const payload = publishPayload(
    version.compiled,
    popup.content,
    inputs.brandName
  )
  const { error } = await untyped(db).rpc('publish_brand_popup', {
    t: context.tenantId,
    popup: input.id,
    expected: input.expected,
    payload
  })
  if (error) {
    logger.warn('popups.publish_refused', { code: error.code })
    return {
      error: explain(
        error,
        'The popup could not be published. Nothing was changed.'
      )
    }
  }
  // Into the brand's Klaviyo account as a sign-up form, live.
  const sync = await pushPopupForm(
    db,
    context.tenantId,
    {
      name: popup.name,
      brandName: inputs.brandName,
      template: version.compiled,
      content: popup.content,
      reward: formReward(payload)
    },
    popup.klaviyo.formId
  )
  await recordFormSync(db, context.tenantId, input.id, sync)
  revalidatePath('/popups')
  revalidatePath(`/popups/${input.id}`)
  return {
    message: [
      sync.state === 'live'
        ? 'Live. Klaviyo shows it on your website.'
        : `Published in GROS. ${sync.note}`,
      ...sync.warnings
    ].join(' ')
  }
}

export type GoLiveAnswer = ActionAnswer & {
  /**
   * Other popups are live on the store: ask "Replace your current popup?".
   * The exact popups shown go back with Replace; the database pauses only
   * those, or refuses when the live set changed in between.
   */
  replace?: { ids: string[]; names: string[] }
  /** It is live now. */
  live?: boolean
  /** Live, but something in Klaviyo is still the owner's to do. */
  warning?: string
  /** The store's website has already loaded its popup (one line added). */
  installed?: boolean
  /** GROS could not make a sign-up list: the owner picks one of his own. */
  pickList?: PopupList[]
}

/** POP-VISIT-302: who sees it, chosen on the check before going live. */
export async function setPopupAudience(input: {
  id: string
  expected: number
  hideFrom?: Audience[]
}): Promise<ActionAnswer & { revision?: number }> {
  const session = await editorSession()
  if ('error' in session) return { error: session.error }
  const { context, db } = session
  const hideFrom = z
    .array(z.enum(audienceKeys))
    .max(4)
    .optional()
    .safeParse(input.hideFrom)
  if (
    !uuid.safeParse(input.id).success ||
    !Number.isInteger(input.expected) ||
    !hideFrom.success
  )
    return { error: 'Reload the page and try again.' }
  if (shownToNobody({ hideFrom: hideFrom.data }))
    return { error: 'Choose at least one kind of visitor.' }
  const found = await readBrandPopup(db, context.tenantId, input.id)
  if (!found?.version)
    return { error: 'This popup could not be read. Reload the page.' }
  const { popup } = found
  if (popup.revision !== input.expected)
    return {
      error:
        'This popup changed since you opened it. Look at it again, then try once more.'
    }
  // Only this one rule changes: whatever else waits for the owner (an offer
  // that ended) is said by the check itself, never as a refused tick.
  const { data, error } = await untyped(db).rpc('save_brand_popup', {
    t: context.tenantId,
    popup: popup.id,
    expected: popup.revision,
    name: popup.name,
    content: {
      ...popup.content,
      display: { ...popup.content.display, hideFrom: hideFrom.data }
    },
    version: null
  })
  if (error) return { error: explain(error, 'That was not saved. Try again.') }
  revalidatePath('/popups')
  revalidatePath(`/popups/${popup.id}`)
  return { message: 'Saved', revision: Number(data) }
}

const goLiveInput = z.object({
  id: z.uuid(),
  expected: z.number().int().min(1),
  /** The live popups the owner agreed to replace (ids from `replace`). */
  replace: z.array(z.uuid()).max(20).optional(),
  /** A list the owner picked when GROS could not make one. */
  listId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,64}$/)
    .optional(),
  /** Klaviyo popups the owner asked GROS to turn off (POP-UX-201). */
  offForms: z
    .array(z.string().regex(/^[A-Za-z0-9]{1,32}$/))
    .max(8)
    .optional(),
  /** The Ready screen measured the popup at desktop and phone size. */
  fit: z.literal('ok')
})

/** The other live popups of the store, ordered by id (the Replace set). */
async function otherLive(
  db: Parameters<typeof readBrandPopup>[0],
  tenantId: string,
  popupId: string
) {
  const { data, error } = await untyped(db)
    .from('brand_popups')
    .select('id,name')
    .eq('tenant_id', tenantId)
    .eq('status', 'published')
    .neq('id', popupId)
    .order('id')
    .limit(20)
  if (error) return null
  return (data ?? []).map((r) => ({ id: String(r.id), name: String(r.name) }))
}

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && [...a].sort().join() === [...b].sort().join()

/**
 * POP-AUTO-101 "Go live": GROS fills what it can by itself (the best
 * approved code, the main sign-up list or a new "Popup sign-ups" list, the
 * website, the privacy link), checks the rest on the server, and publishes
 * to the GROS embed (the same document as the preview). One live popup per
 * store: when others are live it asks first, and with the exact popups the
 * owner agreed to replace it pauses those in the same transaction.
 */
export async function goLivePopup(input: {
  id: string
  expected: number
  replace?: string[]
  listId?: string
  offForms?: string[]
  fit?: 'ok'
}): Promise<GoLiveAnswer> {
  const session = await editorSession()
  if ('error' in session) return { error: session.error }
  const { context, db } = session
  const valid = goLiveInput.safeParse(input)
  if (!valid.success)
    return valid.error.issues.some((i) => i.path[0] === 'fit')
      ? {
          error:
            'Wait until GROS has checked that the popup fits desktop and phone.'
        }
      : { error: 'Reload the page and try again.' }
  const { id, expected: opened, replace, listId, offForms } = valid.data
  const found = await readBrandPopup(db, context.tenantId, id)
  if (!found?.version)
    return { error: 'This popup could not be read. Reload the page.' }
  const { popup, version } = found
  if (popup.status === 'archived')
    return { error: 'Restore this popup before it goes live.' }
  if (popup.revision !== opened)
    return {
      error:
        'This popup changed since you opened it. Look at it again, then try once more.'
    }
  const inputs = await readBrandInputs(db, context.tenantId, context, {
    listId: listId ?? popup.content.list?.id
  })
  if (inputs.listsError) return { error: inputs.listsError }
  if (inputs.listsAreSample)
    return {
      error:
        'Connect your Klaviyo account first, so sign-ups have a list to join.'
    }
  const offers = await approvedCodes(db, context.tenantId)
  const fill = autoFill({
    popupId: popup.id,
    template: version.compiled,
    content: popup.content,
    ...offers,
    live: liveAsSaved(popup),
    lists: inputs.lists,
    listsAreSample: inputs.listsAreSample,
    listsError: inputs.listsError,
    listsPartial: inputs.listsPartial,
    domain: inputs.domain,
    privacyUrl: inputs.privacyUrl,
    photos: inputs.photos
  })
  let content = fill.content
  if (lostNewVisitorOffer(content.offer, offers))
    return {
      error:
        'The offer you chose for new visitors has ended, is above your limit, or does not work in your store. Choose another offer.'
    }
  let createList = fill.createList
  if (listId) {
    const picked = inputs.lists.find((l) => l.id === listId)
    if (!picked)
      return { error: 'That list is not in your Klaviyo account. Reload.' }
    content = { ...content, list: picked }
    createList = false
  }
  // A missing list is GROS's to make (below), never the owner's to choose.
  const blockers = publishBlockers(
    version.compiled,
    content,
    approvedOfferIds(offers)
  ).filter((b) => !(createList && b.field === 'list'))
  if (blockers.length)
    return { error: blockers.map((b) => b.message).join(' ') }
  const others = await otherLive(db, context.tenantId, popup.id)
  if (!others) return { error: 'Your popups could not be read. Try again.' }
  const othersIds = others.map((o) => o.id)
  if (others.length && !sameSet(othersIds, replace ?? []))
    return {
      replace: { ids: othersIds, names: others.map((o) => o.name) }
    }
  // Only now (the owner has confirmed any replacement): make the list.
  if (createList) {
    const made = await ensureSignupList(db, context.tenantId)
    if ('error' in made)
      return inputs.lists.length
        ? {
            error: `${made.error} Choose one of your Klaviyo lists for the sign-ups instead.`,
            pickList: inputs.lists
          }
        : { error: made.error }
    content = { ...content, list: made.list }
  }
  // The automatic checks (POP-AUTO-102): the photo, logo and privacy link
  // answer; the brand fonts load or the popup falls back to a standard one.
  const checks = await preflight(content)
  const stop = preflightStops(checks)
  if (stop) return { error: stop }
  let expected = opened
  if (JSON.stringify(content) !== JSON.stringify(popup.content)) {
    const saved = await untyped(db).rpc('save_brand_popup', {
      t: context.tenantId,
      popup: popup.id,
      expected,
      name: popup.name,
      content,
      version: null
    })
    if (saved.error)
      return {
        error: explain(
          saved.error,
          'Your popup could not be set up. Nothing was changed.'
        )
      }
    expected = Number(saved.data)
  }
  // The welcome email (owner decisions): a popup that sends its code by
  // email does so only while GROS's welcome email for this list and code is
  // on; until the owner turns it on, the code shows on screen.
  const code = offerCode(content.offer)
  const emailOn =
    sendsCodeByEmail(content) &&
    !!content.list &&
    !!code &&
    welcomeSendsCode(
      await readWelcome(db, context.tenantId, content.list.id, code)
    )
  const payload = publishPayload(
    version.compiled,
    withDelivery(content, emailOn),
    inputs.brandName
  )
  const { data, error } = await untyped(db).rpc('go_live_brand_popup', {
    t: context.tenantId,
    popup: popup.id,
    expected,
    payload,
    replace_ids: othersIds
  })
  if (error) {
    logger.warn('popups.go_live_refused', { code: error.code })
    if (
      error.code === 'PT409' &&
      /another popup is live|live popups changed/i.test(error.message ?? '')
    ) {
      const now = await otherLive(db, context.tenantId, popup.id)
      if (now?.length)
        return {
          replace: {
            ids: now.map((o) => o.id),
            names: now.map((o) => o.name)
          }
        }
    }
    return {
      error: explain(error, 'The popup could not go live. Nothing was changed.')
    }
  }
  const paused = ((data as { paused?: { id: string }[] } | null)?.paused ??
    []) as { id: string }[]
  // The GROS embed shows it (the same document as the preview). Native
  // Klaviyo form publishing runs only while the server sets
  // POPUP_KLAVIYO_FORMS=on (for the Grey team); otherwise a Klaviyo form an
  // older popup left live is taken off, so a store never shows both.
  if (klaviyoFormsOn()) {
    const sync = await pushPopupForm(
      db,
      context.tenantId,
      {
        name: popup.name,
        brandName: inputs.brandName,
        template: version.compiled,
        content,
        reward: formReward(payload)
      },
      popup.klaviyo.formId
    )
    await recordFormSync(db, context.tenantId, popup.id, sync)
  } else if (popup.klaviyo.formId && popup.klaviyo.state === 'live') {
    const off = await takePopupFormOffline(
      db,
      context.tenantId,
      popup.klaviyo.formId
    )
    await recordFormSync(db, context.tenantId, popup.id, off)
  }
  for (const old of paused) {
    const was = await readBrandPopup(db, context.tenantId, old.id)
    if (was?.popup.klaviyo.formId && was.popup.klaviyo.state === 'live') {
      const off = await takePopupFormOffline(
        db,
        context.tenantId,
        was.popup.klaviyo.formId
      )
      await recordFormSync(db, context.tenantId, old.id, off)
    }
  }
  // GROS's welcome emails this popup no longer uses (an earlier code or
  // list) go back to draft, so a sign-up never gets an old code.
  const stuck = await retireUnusedWelcomeFlows(
    db,
    context.tenantId,
    content.list && code ? { list: content.list.id, code } : null
  )
  const oldEmail = stuck.length
    ? ` GROS could not switch off your earlier welcome email (${stuck.join(', ')}) in Klaviyo: turn it off there so visitors don’t get an old code.`
    : ''
  // The Klaviyo popups the owner turned off on the check screen, only now
  // that the new one is live, so the store is never without a popup.
  const stillOn: string[] = []
  for (const form of new Set(offForms ?? [])) {
    const off = await takePopupFormOffline(db, context.tenantId, form)
    if (off.state !== 'off') stillOn.push(form)
  }
  const oldPopup = stillOn.length
    ? ' GROS could not turn off your old popup in Klaviyo. Turn it off there, under Sign-up forms, so shoppers do not see two.'
    : ''
  // The store's one embed line (made the first time).
  const embed = await ensureStoreEmbed(db, context.tenantId)
  revalidatePath('/popups')
  revalidatePath(`/popups/${popup.id}`)
  revalidatePath(`/popups/${popup.id}/ready`)
  const installed = !!embed?.installedSeenAt || !!popup.installedSeenAt
  return {
    live: true,
    installed,
    ...(oldEmail || oldPopup
      ? { warning: `${oldEmail}${oldPopup}`.trim() }
      : {}),
    message:
      (paused.length
        ? 'Live. Your previous popup is paused.'
        : installed
          ? 'Live.'
          : 'Live. Add the line below to your store so visitors see it.') +
      oldEmail +
      oldPopup
  }
}

const photoInput = z.object({
  id: z.uuid(),
  expected: z.number().int().min(1),
  url: z.string().trim().min(1).max(600)
})

/**
 * POP-IMG-101: "Change photo" on the Ready screen: one tap on another
 * library photo, or a pasted public image link. Never a library photo
 * whose check found words. The owner's pick is his own (GROS never swaps
 * it); a library photo not checked yet is shown whole until it is.
 */
export async function choosePopupPhoto(input: {
  id: string
  expected: number
  url: string
}): Promise<ActionAnswer> {
  const session = await editorSession()
  if ('error' in session) return { error: session.error }
  const valid = photoInput.safeParse(input)
  if (!valid.success) return { error: 'Reload the page and try again.' }
  const { context, db } = session
  const { id, expected, url } = valid.data
  const found = await readBrandPopup(db, context.tenantId, id)
  if (!found?.version)
    return { error: 'This popup could not be read. Reload the page.' }
  const { popup } = found
  if (popup.status === 'archived')
    return { error: 'Restore this popup before changing it.' }
  if (popup.revision !== expected)
    return {
      error:
        'This popup changed since you opened it. Look at it again, then try once more.'
    }
  const safe = safeImageUrl(url)
  if (!safe) return { error: 'Use a public https image link.' }
  const brand = await readBrandInputs(db, context.tenantId, context, {
    lists: false,
    privacy: false
  })
  const own = brand.photos.find((p) => p.url === safe)
  if (own && knownBadPhoto(own))
    return { error: 'This photo has words or badges on it. Choose another.' }
  const checked = !!own?.check && cleanPhoto(own.check)
  const content = own
    ? withPhoto(
        popup.content,
        {
          url: safe,
          checked,
          focus: checked ? photoFocus(own.check) : null
        },
        'owner'
      )
    : withPhoto(
        popup.content,
        { url: safe, checked: true, focus: null },
        'owner'
      )
  const saved = await untyped(db).rpc('save_brand_popup', {
    t: context.tenantId,
    popup: popup.id,
    expected,
    name: popup.name,
    content,
    version: null
  })
  if (saved.error)
    return {
      error: explain(saved.error, 'The photo could not be changed. Try again.')
    }
  revalidatePath(`/popups/${popup.id}`)
  revalidatePath(`/popups/${popup.id}/ready`)
  return {
    message:
      popup.status === 'published'
        ? 'Photo changed. Choose “Update live popup” to show it on your store.'
        : 'Photo changed.'
  }
}

/** The popup's list and current code, when it sends its code by email. */
async function welcomeTarget(
  db: Parameters<typeof readBrandPopup>[0],
  tenantId: string,
  id: string
) {
  const found = await readBrandPopup(db, tenantId, id)
  if (!found?.version) return null
  // The offer the Ready page shows: the new visitor's, unless the popup is
  // live as saved or the owner picked another for it (POP-OFFER-202).
  const offers = await approvedCodes(db, tenantId)
  const content = {
    ...found.popup.content,
    offer: popupOffer(found.popup.content.offer, offers, {
      needs: needsDiscount(found.version.compiled),
      live: liveAsSaved(found.popup)
    })
  }
  const code = offerCode(content.offer)
  if (!content.list || !code || !sendsCodeByEmail(content)) return null
  return { found, list: content.list, code, label: offerLabel(content.offer)! }
}

/**
 * POP-AUTO-102 (owner decision 2): the owner's (or an admin's) "Make the
 * welcome email" on the Ready screen: GROS makes it in Klaviyo as a draft
 * for the popup's list and current code. Nothing is sent until the owner
 * turns it on.
 */
export async function makeWelcomeEmail(id: string): Promise<ActionAnswer> {
  const session = await editorSession()
  if ('error' in session) return { error: session.error }
  if (!uuid.safeParse(id).success)
    return { error: 'Reload the page and try again.' }
  const { context, db } = session
  const target = await welcomeTarget(db, context.tenantId, id)
  if (!target)
    return {
      error: 'This popup does not send a code by email. Reload the page.'
    }
  const inputs = await readBrandInputs(db, context.tenantId, context)
  if (inputs.listsError) return { error: inputs.listsError }
  if (inputs.listsAreSample)
    return { error: 'Connect your Klaviyo account first.' }
  const { content } = target.found.popup
  const made = await ensureWelcomeFlow(db, context.tenantId, target.list.id, {
    brandName: inputs.brandName,
    code: target.code,
    offer: target.label,
    terms: neverDiscountWords(
      (await readShopperOffers(db, context.tenantId))?.plan?.neverDiscount ?? []
    ),
    primary: content.values.primary,
    onPrimary: content.values.onPrimary,
    shopUrl: content.origins[0] ?? null
  })
  revalidatePath(`/popups/${id}/ready`)
  if (made.state === 'draft')
    return {
      message:
        'Your welcome email is in Klaviyo as a draft. Turn it on when you are ready.'
    }
  if (made.state === 'live') return { message: 'Your welcome email is on.' }
  if (made.state === 'creating')
    return { message: 'GROS is making your welcome email. Reload in a minute.' }
  if (made.state === 'failed' || made.state === 'unknown')
    return { error: made.note }
  return { error: 'Reload the page and try again.' }
}

/**
 * POP-AUTO-102 (owner decision 2): the owner's one click that turns on the
 * welcome email GROS made for this popup's list and code. Owner only. When
 * the popup is live as it was published, it switches to "Check your inbox"
 * at once (the same popup, published again with the email delivery).
 */
export async function turnOnWelcomeEmail(id: string): Promise<ActionAnswer> {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner')
    return { error: 'Only the workspace owner can turn on the welcome email.' }
  const db = await createClient()
  if (!db || getServerEnvironment().AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' }
  if (!uuid.safeParse(id).success)
    return { error: 'Reload the page and try again.' }
  const target = await welcomeTarget(db, context.tenantId, id)
  if (!target) return { error: 'This popup has no welcome email to turn on.' }
  // The lists and codes live popups send by email right now: their
  // welcome emails are never switched off by this click.
  const live = await untyped(db)
    .from('brand_popups')
    .select('published_payload')
    .eq('tenant_id', context.tenantId)
    .eq('status', 'published')
    .limit(20)
  if (live.error) return { error: 'Your popups could not be read. Try again.' }
  const liveByEmail = ((live.data ?? []) as { published_payload: unknown }[])
    .map((r) => r.published_payload as Record<string, unknown> | null)
    .flatMap((p) => {
      const list = (p?.list as { id?: unknown } | null)?.id
      const code = (p?.reward as { code?: unknown } | null)?.code
      const byEmail =
        (p?.success as { showCode?: unknown } | undefined)?.showCode === false
      return byEmail && typeof list === 'string' && typeof code === 'string'
        ? [{ list, code }]
        : []
    })
  const done = await turnOnWelcome(
    db,
    context.tenantId,
    target.list.id,
    target.code,
    liveByEmail
  )
  if ('error' in done) return { error: done.error }
  revalidatePath(`/popups/${id}/ready`)
  // The live popup switches to "Check your inbox" when it is live exactly
  // as saved (no unpublished changes) and is the store's only live popup.
  const { popup, version } = target.found
  if (
    popup.status !== 'published' ||
    popup.publishedRevision !== popup.revision ||
    !version
  )
    return {
      message:
        popup.status === 'published'
          ? 'Your welcome email is on. Go live again to switch your popup to “Check your inbox”.'
          : 'Your welcome email is on.'
    }
  const inputs = await readBrandInputs(db, context.tenantId, context)
  const others = await otherLive(db, context.tenantId, popup.id)
  if (!others || others.length)
    return {
      message:
        'Your welcome email is on. Go live again to switch your popup to “Check your inbox”.'
    }
  const { error } = await untyped(db).rpc('go_live_brand_popup', {
    t: context.tenantId,
    popup: popup.id,
    expected: popup.revision,
    payload: publishPayload(version.compiled, popup.content, inputs.brandName),
    replace_ids: []
  })
  if (error) {
    logger.warn('popups.welcome_switch_refused', { code: error.code })
    return {
      message:
        'Your welcome email is on. Go live again to switch your popup to “Check your inbox”.'
    }
  }
  revalidatePath('/popups')
  revalidatePath(`/popups/${popup.id}`)
  return {
    message: 'Your welcome email is on. Your popup now says “Check your inbox”.'
  }
}

const popupActions = z.enum(['pause', 'resume', 'archive', 'restore'])

export async function setBrandPopupStatus(
  id: string,
  action: string
): Promise<ActionAnswer> {
  const session = await editorSession()
  if ('error' in session) return { error: session.error }
  const a = popupActions.safeParse(action)
  if (!a.success || !uuid.safeParse(id).success)
    return { error: 'Reload the page and try again.' }
  const { context, db } = session
  if (a.data === 'resume') {
    // What it gave when it went off may no longer work (SHOPIFY-ACCESS: in
    // the store either); the half-hourly check would only stop it later.
    const { data, error } = await untyped(db)
      .from('brand_popups')
      .select('published_payload')
      .eq('tenant_id', context.tenantId)
      .eq('id', id)
      .maybeSingle()
    const given = givenOffers(
      (data?.published_payload ?? null) as Record<string, unknown> | null
    )
    if (error || given.length) {
      const approved = error
        ? null
        : await approvedCodesOrNull(db, context.tenantId)
      if (!approved)
        return { error: 'Your offers could not be read. Try again.' }
      const ids = approvedOfferIds(approved)
      if (given.some((g) => !ids.has(g.id)))
        return {
          error:
            'Its offer has ended, is above your limit, or does not work in your store. Choose another, then go live.'
        }
    }
  }
  const { error } = await untyped(db).rpc('set_brand_popup_status', {
    t: context.tenantId,
    popup: id,
    action: a.data
  })
  if (error)
    return { error: explain(error, 'The status could not be changed.') }
  // A Klaviyo form an older popup left live goes off with it (the GROS
  // embed shows the popup now, POP-AUTO-102; resuming pushes no form).
  let note = ''
  const found = await readBrandPopup(db, context.tenantId, id)
  if (found) {
    if (a.data === 'pause' || a.data === 'archive') {
      if (found.popup.klaviyo.state === 'live') {
        const sync = await takePopupFormOffline(
          db,
          context.tenantId,
          found.popup.klaviyo.formId
        )
        await recordFormSync(db, context.tenantId, id, sync)
        note = sync.state === 'off' ? '' : ` ${sync.note}`
      }
    } else if (a.data === 'resume' && found.version && klaviyoFormsOn()) {
      const inputs = await readBrandInputs(db, context.tenantId, context)
      const payload = publishPayload(
        found.version.compiled,
        found.popup.content,
        inputs.brandName
      )
      const sync = await pushPopupForm(
        db,
        context.tenantId,
        {
          name: found.popup.name,
          brandName: inputs.brandName,
          template: found.version.compiled,
          content: found.popup.content,
          reward: formReward(payload)
        },
        found.popup.klaviyo.formId
      )
      await recordFormSync(db, context.tenantId, id, sync)
      note = sync.state === 'live' ? '' : ` ${sync.note}`
    }
  }
  revalidatePath('/popups')
  revalidatePath(`/popups/${id}`)
  revalidatePath(`/popups/${id}/ready`)
  const words = {
    pause: 'Off.',
    resume: 'Live again.',
    archive: 'Archived.',
    restore: 'Restored. It is off until you turn it live again.'
  }
  return { message: `${words[a.data]}${note}` }
}

export async function duplicateBrandPopup(id: string): Promise<ActionAnswer> {
  const session = await editorSession()
  if ('error' in session) return { error: session.error }
  if (!uuid.safeParse(id).success)
    return { error: 'Reload the page and try again.' }
  const { data, error } = await untyped(session.db).rpc(
    'duplicate_brand_popup',
    { t: session.context.tenantId, popup: id }
  )
  if (error) return { error: explain(error, 'The popup could not be copied.') }
  revalidatePath('/popups')
  redirect(`/popups/${String(data)}`)
}

/**
 * "Reset to brand style": the brand's values made again from today's brand
 * data, and which fields would change. Nothing is saved: the owner sees
 * the list and applies it in the editor, then saves.
 */
export async function brandStyleReset(
  id: string
): Promise<ActionAnswer & { content?: unknown; changes?: string[] }> {
  const session = await editorSession()
  if ('error' in session) return { error: session.error }
  if (!uuid.safeParse(id).success)
    return { error: 'Reload the page and try again.' }
  const { context, db } = session
  const found = await readBrandPopup(db, context.tenantId, id)
  if (!found?.version)
    return { error: 'This popup could not be read. Reload the page.' }
  const inputs = await readBrandInputs(db, context.tenantId, context)
  const fresh = {
    // While the brand's photos are still being checked, the current picture
    // stays (POP-FIX-105).
    ...keepPhotoWhileChecking(
      found.popup.content,
      generateContent(found.version.compiled, inputs).content,
      inputs
    ),
    // A brand-style reset keeps the owner's own questions.
    questions: found.popup.content.questions
  }
  // Settings that are not brand style stay as the owner set them.
  const content = {
    ...found.popup.content,
    values: {
      ...fresh.values,
      privacyUrl: found.popup.content.values.privacyUrl
    },
    sources: fresh.sources,
    fontFaces: fresh.fontFaces,
    design: fresh.design,
    // The crop belongs to the reset's picture (none for a picture without one).
    imageFocus: fresh.imageFocus
  }
  return {
    content,
    changes: resetChanges(found.popup.content, content).map(
      (k) => slotLabels[k]
    )
  }
}

export type InstallCheck = ActionAnswer & {
  /** The website has loaded the published popup at least once. */
  seen?: boolean
  /** The website it was seen on (https://…), when seen. */
  origin?: string | null
  /** When it was first seen, ISO, when seen. */
  at?: string | null
}

/**
 * "Check my site": re-reads the popup and says whether a real page view
 * has arrived from the owner's website (the first view stores where and
 * when). No request is made to the store itself.
 */
export async function checkInstall(id: string): Promise<InstallCheck> {
  const session = await editorSession()
  if ('error' in session) return { error: session.error }
  if (!uuid.safeParse(id).success)
    return { error: 'Reload the page and try again.' }
  const found = await readBrandPopup(session.db, session.context.tenantId, id)
  if (!found) return { error: 'This popup could not be read. Reload the page.' }
  // The store's one line (POP-AUTO-102), or an older tag naming this popup.
  const store = await readStoreEmbed(
    session.db,
    session.context.tenantId
  ).catch(() => null)
  const seenAt = store?.installedSeenAt ?? found.popup.installedSeenAt
  return {
    seen: seenAt !== null,
    origin: store?.installedSeenAt
      ? store.installedOrigin
      : found.popup.installedSeenAt
        ? found.popup.installedOrigin
        : null,
    at: seenAt
  }
}

/** Moves a popup to the style's newest published version (owner's choice). */
export async function upgradeBrandPopup(input: {
  id: string
  expected: number
}): Promise<ActionAnswer> {
  const session = await editorSession()
  if ('error' in session) return { error: session.error }
  const { context, db } = session
  if (!uuid.safeParse(input.id).success)
    return { error: 'Reload the page and try again.' }
  const found = await readBrandPopup(db, context.tenantId, input.id)
  const target = found?.template?.publishedVersion
  if (!found || !target || target === found.popup.templateVersion)
    return { error: 'There is no newer version of this style.' }
  const { error } = await untyped(db).rpc('save_brand_popup', {
    t: context.tenantId,
    popup: input.id,
    expected: input.expected,
    name: found.popup.name,
    content: found.popup.content,
    version: target
  })
  if (error)
    return { error: explain(error, 'The popup could not be upgraded.') }
  revalidatePath(`/popups/${input.id}`)
  return {
    message: `Now on version ${target} of the style. Check the preview, then publish again to update your website.`
  }
}
