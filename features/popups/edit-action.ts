'use server'

import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { runAi } from '@/features/ai/run'
import { aiSetup, cappedAiEnv } from '@/features/ai/setup'
import { runAgent } from '@/features/agents/runtime'
import {
  SupabaseMemoryStore,
  SupabaseRunLog
} from '@/features/agents/supabase-stores'
import { readPhotoLibrary } from '@/features/onboarding/photo-library'
import { brandFonts } from '@/features/onboarding/brand-fonts'
import { readBrandPopup, readBrandInputs, readPhotoChecks } from './data'
import { cleanPhotos } from './photo-check'
import { parseContent, type PopupContent } from './content'
import { applyPopupEdit, popupEditorAgent } from './edit-agent'
import { popupDisplayAgent, displayOnlyPatch } from './display-agent'
import {
  popupOptimizationAgent,
  optimizationAreas,
  optimizationOnlyPatch,
  type OptimizationArea
} from './optimization-agent'

const inputSchema = z.object({
  intent: z.enum(['edit', 'display', 'optimize']).default('edit'),
  areas: z.array(z.enum(optimizationAreas)).min(1).max(4).optional(),
  id: z.uuid(),
  expected: z.number().int().min(1),
  request: z.string().trim().min(1).max(2000),
  step: z.enum(['teaser', 'game', 'ask', 'signup', 'success']),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        text: z.string().max(2000)
      })
    )
    .max(8)
    .optional(),
  content: z.unknown()
})

/** Propose against the owner's current local draft. Saving remains explicit. */
export async function editPopup(input: {
  intent?: 'edit' | 'display' | 'optimize'
  areas?: OptimizationArea[]
  id: string
  expected: number
  request: string
  step: string
  history?: { role: 'user' | 'assistant'; text: string }[]
  content: unknown
}): Promise<{ error?: string; message?: string; content?: PopupContent }> {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner' && context.tenantRole !== 'admin')
    return { error: 'Only the owner or an admin can edit this popup.' }
  const valid = inputSchema.safeParse(input)
  if (!valid.success)
    return { error: 'Describe the change in up to 2,000 characters.' }
  if (valid.data.intent === 'optimize' && !valid.data.areas?.length)
    return { error: 'Choose what to optimize first.' }
  if ((JSON.stringify(valid.data.content) ?? '').length > 50000)
    return { error: 'This draft is too large to edit.' }
  const db = await createClient()
  if (!db) return { error: 'Please sign in again.' }
  const found = await readBrandPopup(db, context.tenantId, valid.data.id)
  if (!found?.version || found.popup.status === 'archived')
    return { error: 'This popup is unavailable.' }
  if (found.popup.revision !== valid.data.expected)
    return { error: 'This popup changed elsewhere. Reload before editing.' }
  const draft = parseContent(valid.data.content)
  if (draft.problems.length) return { error: draft.problems[0]!.message }
  const setup = aiSetup('copy')
  if (!setup.ready || setup.provider === 'fake')
    return {
      error:
        'AI editing is not connected. Use the text, photo and setup tools in chat.'
    }
  const [brand, library, fonts, checks] = await Promise.all([
    readBrandInputs(db, context.tenantId, context),
    readPhotoLibrary(db, context.tenantId).catch(() => []),
    brandFonts(db, context.tenantId).catch(() => []),
    readPhotoChecks(db, context.tenantId).catch(() => new Map())
  ])
  // The AI may only pick photos with no words on them (POP-FIX-105).
  const photos = cleanPhotos(
    library.map((p) => ({
      url: p.url,
      kind:
        p.kind === 'product' ? ('product' as const) : ('lifestyle' as const),
      check: checks.get(p.url) ?? null
    }))
  )
  const assets = {
    photos: [
      ...new Set(
        [
          brand.logo,
          draft.content.values.image,
          ...photos.slice(0, 24).map((p) => p.url)
        ].filter((x): x is string => !!x)
      )
    ],
    fonts: [
      ...new Set(
        [
          ...fonts.map((f) => f.family),
          draft.content.values.headingFont,
          draft.content.values.bodyFont
        ].filter(Boolean)
      )
    ]
  }
  try {
    // Resource authorization and all popup reads above use the member client.
    // Metering, shared memory and run logging use existing server-only RPCs.
    const service = createServiceClient()
    if (!service)
      return {
        error:
          'AI editing is temporarily unavailable. Use the tools in chat to keep editing.'
      }
    const result = await runAgent(
      valid.data.intent === 'display'
        ? popupDisplayAgent
        : valid.data.intent === 'optimize'
          ? popupOptimizationAgent
          : popupEditorAgent,
      {
        request: valid.data.request,
        areas: valid.data.areas,
        history: valid.data.history,
        step: valid.data.step,
        content: draft.content,
        brandName: brand.brandName,
        template: {
          title: found.template?.title ?? 'Popup',
          boundSlots: found.version.compiled.boundSlots,
          interaction: found.version.compiled.interaction.kind
        },
        ...assets
      },
      {
        tenantId: context.tenantId,
        industry: null,
        callerKey: `popup:${found.popup.id}`,
        memory: new SupabaseMemoryStore(service),
        log: new SupabaseRunLog(service),
        ai: (call) =>
          runAi(call, {
            ledger: new SupabaseBudgetLedger(service),
            env: cappedAiEnv(call.purpose, process.env, 25000)
          })
      }
    )
    if (!result.ok || result.provider === 'fake')
      return {
        error:
          !result.ok && result.code === 'cap_reached'
            ? 'Your AI allowance is used up. Use the tools in chat to keep editing.'
            : 'The AI could not finish this edit. Your popup has not changed. Try again.'
      }
    if (valid.data.intent === 'display' && !displayOnlyPatch(result.output))
      return {
        error:
          'The display recommendation was not usable. Your settings have not changed.'
      }
    if (
      valid.data.intent === 'optimize' &&
      !optimizationOnlyPatch(result.output, valid.data.areas!)
    )
      return {
        error:
          'The alternative changed settings outside your selection. Your popup has not changed.'
      }
    return applyPopupEdit(draft.content, result.output, assets)
  } catch {
    return {
      error:
        'The AI could not finish this edit. Your popup has not changed. Try again.'
    }
  }
}
