import 'server-only'
import { cloneDesignProvider } from './clone-design-provider'
import { aiAvailability } from '@/features/ai/setup'
import { exactCloneAgent } from './exact-clone'
import { blocksDocument } from './blocks'
import { z } from 'zod'
import { forStorage } from '@/features/design-engine/stored'
import { offersAt } from '@/features/email-build/ports'
import { SupabaseOfferSource } from '@/features/offers/source'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { ownStoreSource } from '@/features/onboarding/store-source'
import { readReferenceOriginal } from '@/features/campaign-workspace/reference-layout'
import { readBrandWorkspace } from './source'
import { readBrandArchive } from './archive-source'
import {
  queueFigmaDesign,
  figmaOutcome,
  figmaWorkspaces,
  type DesignConsumer
} from './jobs'
import { blueprintSchema } from '@/features/design-engine/blueprint'
export async function workerBrandContext(
  db: SupabaseClient<Database>,
  tenant: string,
  actor: string
): Promise<ClientRequestContext> {
  const [membership, brand, profile] = await Promise.all([
    db
      .from('tenant_memberships')
      .select('role,status')
      .eq('tenant_id', tenant)
      .eq('profile_id', actor)
      .maybeSingle(),
    db
      .from('tenants')
      .select('name,slug,timezone,status')
      .eq('id', tenant)
      .maybeSingle(),
    db.from('profiles').select('status').eq('id', actor).maybeSingle()
  ])
  if (
    membership.error ||
    brand.error ||
    profile.error ||
    profile.data?.status !== 'active' ||
    membership.data?.status !== 'active' ||
    !['owner', 'admin'].includes(membership.data.role) ||
    brand.data?.status !== 'active'
  )
    throw new Error('Brand design access changed')
  return {
    kind: 'client',
    tenantId: tenant,
    userId: actor,
    tenantRole: membership.data.role as 'owner' | 'admin',
    tenantName: brand.data.name,
    tenantSlug: brand.data.slug,
    timezone: brand.data.timezone
  }
}
export async function requestNativeDesign(
  db: SupabaseClient<Database>,
  consumer: DesignConsumer,
  input: {
    referenceId?: string
    uploadId?: string
    attachment?: { id: string; chatId: string }
    sendAt?: string
    offerCode?: string
    subject?: string
    preview?: string
    copy?: { headline: string[]; body: string[]; button: string[] }
    productIds?: string[]
    blocks?: unknown[]
    campaignSetup?: {
      brief: string
      goal: string
      productIds: string[]
      offerCode: string | null
    }
  }
) {
  const job = await queueFigmaDesign(db, consumer, async () => {
    const context = await workerBrandContext(
      db,
      consumer.tenantId,
      consumer.actorId
    )
    const [workspace, archive, store, binding] = await Promise.all([
      readBrandWorkspace(db, context),
      readBrandArchive(db, context),
      ownStoreSource(db).read(consumer.tenantId),
      figmaWorkspaces(db)
        .select('*')
        .eq('tenant_id', consumer.tenantId)
        .maybeSingle()
    ])
    if (binding.error) throw new Error('Figma brand binding unavailable')
    const planKey = binding.data?.plan_key ?? process.env.FIGMA_PLAN_KEY
    if (!planKey)
      throw new Error(
        'The Figma backend needs its team connection before it can design.'
      )
    const designProvider =
      input.referenceId || input.uploadId
        ? cloneDesignProvider({
            cloneDesignProvider:
              process.env.FIGMA_CLONE_PROVIDER?.trim() || undefined
          })
        : null
    if (
      designProvider === 'anthropic' &&
      !aiAvailability('plan', {
        ...process.env,
        AI_V2_PROVIDER: designProvider
      }).live
    )
      throw new Error(
        'Connect the Anthropic API in GROS before starting a Claude reference design.'
      )
    let reference: unknown,
      original: null | { id: string; subject: string; html: string } = null,
      referenceImage: null | { mediaType: string; base64: string } = null
    if (input.attachment) {
      // Chat files and email uploads have different authorization paths and identities.
      // Do not reinterpret a chat file ID as an email_uploads ID or silently use a generic layout.
      throw new Error(
        'This attachment needs a saved measured layout before Figma can reproduce it. Choose a saved reference design or an imported email design.'
      )
    } else if (input.referenceId) {
      z.uuid().parse(input.referenceId)
      original = await readReferenceOriginal(
        db,
        consumer.tenantId,
        input.referenceId
      )
      if (!original)
        throw new Error('This reference is no longer available to the brand.')
      const row = await db
        .from('competitor_emails')
        .select('inbox_message_id')
        .eq('id', input.referenceId)
        .maybeSingle()
      if (row.error || !row.data?.inbox_message_id)
        throw new Error('The selected design has no saved source.')
      const bp = await db
        .from('inbox_blueprints')
        .select('blueprint,state')
        .eq('inbox_message_id', row.data.inbox_message_id)
        .maybeSingle()
      if (bp.error || bp.data?.state !== 'ready')
        throw new Error(
          'The reference layout is not ready yet. The design was not replaced with a generic email.'
        )
      reference = bp.data.blueprint
      const shot = await db.storage
        .from('inbox-assets')
        .download(`shot/${row.data.inbox_message_id}.jpg`)
      if (!shot.error && shot.data && shot.data.size < 1500000)
        referenceImage = {
          mediaType: 'image/jpeg',
          base64: Buffer.from(await shot.data.arrayBuffer()).toString('base64')
        }
    } else if (input.uploadId) {
      z.uuid().parse(input.uploadId)
      const upload = await db
        .from('email_uploads')
        .select('id,name,blueprint,state')
        .eq('tenant_id', consumer.tenantId)
        .eq('id', input.uploadId)
        .maybeSingle()
      if (
        upload.error ||
        upload.data?.state !== 'ready' ||
        !upload.data.blueprint
      )
        throw new Error('The uploaded design is not ready for Figma.')
      reference = forStorage(blueprintSchema.parse(upload.data.blueprint))
      original = {
        id: upload.data.id,
        subject: upload.data.name,
        html: 'Uploaded email design; original retained privately in GROS.'
      }
    } else
      reference = {
        version: 1,
        width: 600,
        page: '#ffffff',
        body: '#ffffff',
        bottom: 0,
        margin: { top: 0, bottom: 0 },
        sections: [
          {
            ordinal: 1,
            kind: 'hero',
            gapBefore: 0,
            x: 0,
            width: 600,
            height: 600,
            background: null,
            around: '#ffffff',
            bottom: 0,
            unsupported: null,
            items: [
              {
                type: 'image',
                role: 'hero_photo',
                x: 0,
                width: 600,
                height: 600,
                gapBefore: 0,
                src: null,
                alt: 'Brand hero area',
                href: null,
                radius: 0
              }
            ]
          },
          {
            ordinal: 2,
            kind: 'product_grid',
            gapBefore: 0,
            x: 0,
            width: 600,
            height: 300,
            background: null,
            around: '#ffffff',
            bottom: 0,
            unsupported: null,
            items: []
          }
        ]
      }
    const setup = input.campaignSetup
    if (setup && store.sample)
      throw new Error('Reconnect the real catalog before building this setup.')
    const sendAt = input.sendAt ?? new Date().toISOString()
    const offers = await offersAt(
      new SupabaseOfferSource(db),
      consumer.tenantId,
      setup && Date.parse(sendAt) < Date.now()
        ? new Date().toISOString()
        : sendAt
    )
    const offerCode = setup ? setup.offerCode : input.offerCode
    const offer = offerCode
      ? offers.codes.find(
          (c) =>
            c.code.toLowerCase() === offerCode.toLowerCase() &&
            c.percent <= offers.maxDiscountPercent
        )
      : null
    if (offerCode && !offer)
      throw new Error('The campaign offer is no longer valid.')
    const productIds = setup?.productIds ?? input.productIds
    const candidates = store.products.filter(
      (p) =>
        p.featurable &&
        (!productIds || productIds.includes(p.id)) &&
        (setup
          ? !!p.url && !!p.image
          : !/package protection|shipping protection|gift card/i.test(p.title))
    )
    if (setup?.productIds.some((id) => !candidates.some((p) => p.id === id)))
      throw new Error(
        'A selected product is no longer available. Rebuild the setup with current products.'
      )
    const chosen = original ? candidates : candidates.slice(0, 2)
    if (!chosen.length)
      throw new Error('A real catalog product is needed for this email design.')
    const products = chosen.map((p) => ({
      id: p.id,
      title: p.title,
      price: p.price,
      url: p.url,
      photo: { src: p.image, width: 600, height: 600, alt: p.title }
    }))
    const lifestyle = archive.assets.find(
      (a) => a.kind === 'brand_photo' && a.details.kind === 'lifestyle'
    )
    const words = input.copy ?? {
      headline: [
        `Discover ${workspace.name}`,
        'Find your next favourite',
        'Made for your everyday'
      ],
      body: [
        `Explore the ${workspace.name} collection and find what belongs in your routine.`,
        `Browse the collection and choose what fits your day.`
      ],
      button: ['Explore the collection']
    }
    const rules = {
      offer: offer ? { code: offer.code, percent: offer.percent } : null,
      maxDiscountPercent: setup
        ? (offer?.percent ?? 0)
        : offers.maxDiscountPercent
    }
    let document = input.blocks
      ? blocksDocument(input.blocks, store.brand)
      : undefined
    if (original) {
      if (!referenceImage)
        throw new Error(
          'The original reference screenshot is unavailable. Exact cloning is paused; no generic remix was created.'
        )
      document = undefined // A leased planner must reconstruct the actual reference first.
    }
    return {
      workspace,
      archive,
      planKey,
      workspaceBinding: binding.data
        ? {
            tenantId: consumer.tenantId,
            fileKey: binding.data.file_key,
            planKey,
            pages: binding.data.pages
          }
        : undefined,
      mode: original || document ? 'document' : 'remix',
      ...(document ? { document } : {}),
      ...(original
        ? {
            intent: 'exact-clone',
            ...(designProvider === 'anthropic'
              ? { cloneDesignProvider: designProvider }
              : {}),
            exactPromptVersion: exactCloneAgent.version,
            exactInputs: {
              rules: { ...rules, allowedProductIds: chosen.map((p) => p.id) },
              copy: setup
                ? { ownerBrief: setup.brief, messageGoal: setup.goal }
                : (input.blocks ?? input.copy ?? null),
              ...(setup ? { selectedProductIds: setup.productIds } : {})
            }
          }
        : {}),
      jobId: consumer.id,
      referenceId: input.referenceId ?? input.uploadId ?? consumer.id,
      reference: original,
      referenceImage,
      subject:
        input.subject ?? `${workspace.name} · Discover your next everyday`,
      preview: input.preview ?? '',
      assetHosts: [
        ...new Set([
          'cdn.shopify.com',
          'd3k81ch9hvuctc.cloudfront.net',
          ...(process.env.NEXT_PUBLIC_SUPABASE_URL
            ? [new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname]
            : []),
          new URL(workspace.site).hostname,
          'www.' + new URL(workspace.site).hostname.replace(/^www\./, ''),
          ...(process.env.FIGMA_ASSET_HOSTS ?? '').split(',').filter(Boolean)
        ])
      ],
      swap: {
        source: blueprintSchema.parse(reference),
        brand: {
          name: workspace.name,
          site: workspace.site,
          ink: workspace.colors.ink,
          background: workspace.colors.paper,
          accent: workspace.colors.accent,
          dark: workspace.colors.ink,
          headingFont: workspace.fonts[0],
          bodyFont: workspace.fonts[1] ?? workspace.fonts[0],
          logo: workspace.logos[0]
            ? {
                src: workspace.logos[0],
                width: 500,
                height: 150,
                alt: workspace.name
              }
            : null,
          photos: lifestyle
            ? [
                {
                  src: lifestyle.url,
                  width: 600,
                  height: 600,
                  alt: lifestyle.label
                }
              ]
            : [],
          tokens: store.tokens
        },
        products,
        words,
        rules
      }
    }
  })
  return figmaOutcome(job)
}
