'use server'

import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { chatAi, claudeChatEnv } from '@/features/ai/chat'
import { fits } from '@/features/ai/chat-rules'
import { aiSetup } from '@/features/ai/setup'
import { runAgent } from '@/features/agents/runtime'
import {
  SupabaseMemoryStore,
  SupabaseRunLog
} from '@/features/agents/supabase-stores'
import { brandFonts } from '@/features/onboarding/brand-fonts'
import { readBrandPopup, readBrandInputs } from './data'
import { cleanPhotos } from './photo-check'
import { parseContent, type PopupContent } from './content'
import { applyPopupEdit, popupEditorAgent, popupEditOutput } from './edit-agent'
import { popupFacts } from './chat-facts'
import { popupDisplayAgent, displayOnlyPatch } from './display-agent'
import { popupStepNames } from './steps'
import type { popupTools } from './tools'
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
  step: z.enum(['teaser', ...popupStepNames]),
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
}): Promise<{
  error?: string
  message?: string
  content?: PopupContent
  tool?: (typeof popupTools)[number]
}> {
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
  if (!claudeChatEnv() && (!setup.ready || setup.provider === 'fake'))
    return {
      error:
        'AI editing is not connected. Use the text, photo and setup tools in chat.'
    }
  const [brand, fonts, facts] = await Promise.all([
    readBrandInputs(db, context.tenantId, context),
    brandFonts(db, context.tenantId).catch(() => []),
    // GROS-SMART-006: the chat answers from the popup's own results. The two
    // recommendation buttons keep their own rules and get none.
    valid.data.intent === 'edit'
      ? popupFacts(db, context.tenantId, found.popup).catch(() => null)
      : null
  ])
  // The AI may only pick photos with no words on them (POP-FIX-105); the
  // brand inputs carry the library with each photo's check.
  const photos = cleanPhotos(brand.photos)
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
        ...(facts ? { facts } : {}),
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
          chatAi(call, {
            ledger: new SupabaseBudgetLedger(service),
            timeoutMs: 60_000,
            check: fits(popupEditOutput)
          })
      }
    )
    if (!result.ok || result.provider === 'fake')
      return {
        error:
          !result.ok && result.code === 'cap_reached'
            ? 'There are not enough GROS credits for this right now. The owner can check Credits in Settings. You can keep editing with the tools in chat.'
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
