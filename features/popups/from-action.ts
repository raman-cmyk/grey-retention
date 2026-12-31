'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { runAgent } from '@/features/agents/runtime'
import {
  SupabaseMemoryStore,
  SupabaseRunLog
} from '@/features/agents/supabase-stores'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { runAi } from '@/features/ai/run'
import { aiSetup, aiTakesPictures, cappedAiEnv } from '@/features/ai/setup'
import { requireRequestContext } from '@/features/auth/application/request-context'
import type { AiImage } from '@/lib/providers/contracts'
import { logger } from '@/lib/logger'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { autoName } from './autosetup'
import { asksFirst, generateContent } from './brand-values'
import { offerLabel, parseContent } from './content'
import { readBrandInputs, readGallery, storeImages, untyped } from './data'
import { popupFromAgent } from './from-agent'
import { applySeen, chooseBase, pickable, styleList } from './from-apply'
import {
  logoShows,
  picturesFromLink,
  readPicture,
  sourceLimits
} from './from-source'
import { klaviyoGate } from './klaviyo-gate'
import { freshPhotos } from './photo-now'

const say = {
  who: 'Only the owner or an admin can make popups.',
  signIn: 'Please sign in again.',
  empty: 'Paste a link or add a picture first.',
  picture: 'GROS could not open that picture. Use a PNG or JPG screenshot.',
  link: 'That is not a full link. Copy it from your browser and try again.',
  closed: 'That page did not let GROS in. Take a screenshot of the popup.',
  hidden:
    'GROS could not see a popup at that link. Take a screenshot of the popup and add it here.',
  noPopup:
    'GROS could not see a popup in that picture. Add a screenshot where the popup is open.',
  ai: 'GROS cannot look at pictures yet. Pick a popup from the library.',
  credits:
    'There are not enough GROS credits for this right now. The owner can check Credits in Settings.',
  failed: 'GROS could not make this popup. Nothing was saved. Try again.'
} as const

/**
 * POP-FROM-001: "Make it mine". The owner's link or picture of a popup he
 * likes becomes his own draft: the AI says how the picture is arranged and
 * writes new words, code builds the popup from the brand. The rights are
 * checked before anything is opened or read, and what is in the picture or
 * on the page is only looked at.
 */
export async function popupFrom(form: FormData): Promise<{ error: string }> {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner' && context.tenantRole !== 'admin')
    return { error: say.who }
  const db = await createClient()
  const service = createServiceClient()
  if (!db || !service || process.env.AUTH_MODE === 'demo')
    return { error: say.signIn }
  const file = form.get('picture')
  const link = String(form.get('link') ?? '')
  const hasFile = file instanceof File && file.size > 0
  if (!hasFile && !link.trim()) return { error: say.empty }
  if (hasFile && file.size > sourceLimits.uploadBytes)
    return { error: say.picture }
  if ((await klaviyoGate(db, context.tenantId)) !== 'open')
    return { error: 'Connect Klaviyo first, then make your popup.' }
  const setup = aiSetup('copy')
  if (!setup.ready || setup.provider === 'fake' || !aiTakesPictures('copy'))
    return { error: say.ai }

  let created: string
  try {
    let images: AiImage[]
    if (hasFile) {
      const image = await readPicture(new Uint8Array(await file.arrayBuffer()))
      if (!image) return { error: say.picture }
      images = [image]
    } else {
      const read = await picturesFromLink(link)
      if (!read.ok)
        return {
          error: { link: say.link, closed: say.closed, empty: say.hidden }[
            read.why
          ]
        }
      images = read.images
    }

    const [gallery, brand, usedImages] = await Promise.all([
      readGallery(db),
      readBrandInputs(db, context.tenantId, context),
      storeImages(db, context.tenantId)
    ])
    const styles = pickable(gallery)
    const base = styles[0]
    if (!base) return { error: say.failed }
    // The offer a new popup gives does not depend on its style.
    const offer = generateContent(base.version.compiled, brand, {
      codeChoice: 'best'
    }).content.offer

    const result = await runAgent(
      popupFromAgent,
      {
        images,
        brandName: brand.brandName,
        offer: offerLabel(offer),
        styles: styleList(styles)
      },
      {
        tenantId: context.tenantId,
        industry: null,
        callerKey: 'popup:from-picture',
        memory: new SupabaseMemoryStore(service),
        log: new SupabaseRunLog(service),
        ai: (call) =>
          runAi(call, {
            ledger: new SupabaseBudgetLedger(service),
            env: cappedAiEnv(call.purpose, process.env, 45_000)
          })
      }
    )
    if (!result.ok || result.provider === 'fake')
      return {
        error:
          !result.ok && result.code === 'cap_reached' ? say.credits : say.failed
      }
    const seen = result.output
    if (!seen.popup) return { error: hasFile ? say.noPopup : say.hidden }
    const chosen = chooseBase(styles, seen)
    if (!chosen) return { error: say.failed }

    const { template, version } = chosen.style
    const fresh = await freshPhotos(
      context.tenantId,
      brand.photos,
      version.compiled,
      { brandName: brand.brandName, colors: brand.colors, used: usedImages }
    )
    const generated = generateContent(
      version.compiled,
      { ...brand, photos: fresh.photos },
      {
        askFirst: asksFirst(template) || seen.first === 'questions',
        codeChoice: 'best',
        usedImages: [...usedImages],
        ...(fresh.preferred ? { preferredImages: fresh.preferred } : {})
      }
    ).content
    const made = applySeen(generated, version.compiled, seen, {
      plain: chosen.plain,
      brandColors: brand.colors
    })
    if (
      made.values.logo &&
      made.values.surface !== generated.values.surface &&
      !(await logoShows(made.values.logo, made.values.surface))
    )
      made.values.logo = ''
    const { content, problems } = parseContent(made)
    if (problems.length) {
      logger.warn('popups.from_picture_content', { field: problems[0]!.field })
      return { error: say.failed }
    }
    const { data, error } = await untyped(db).rpc(
      'create_brand_popup_from_version',
      {
        t: context.tenantId,
        template: template.id,
        name: autoName(
          brand.brandName,
          chosen.plain
            ? content.questions.length
              ? 'Questions'
              : content.offer.mode === 'none'
                ? 'Sign-up'
                : 'Welcome offer'
            : template.title,
          new Date(),
          context.timezone
        ),
        expected_version: version.version,
        content
      }
    )
    if (error || !data) {
      logger.warn('popups.from_picture_save', { code: error?.code ?? 'empty' })
      return { error: say.failed }
    }
    created = String(data)
  } catch (error) {
    logger.warn('popups.from_picture_failed', {
      error: error instanceof Error ? error.name : 'unknown'
    })
    return { error: say.failed }
  }
  revalidatePath('/popups')
  redirect(`/popups/${created}`)
}
