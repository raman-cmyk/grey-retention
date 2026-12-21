import 'server-only'
import { z } from 'zod'
import type {
  AiBudgetGroup,
  AiUsageReport,
  BudgetLedger,
  Reservation
} from '@/features/ai/budget-ledger'
import { readBounded } from '@/lib/providers/bounded-read'
import { geminiBaseUrl } from '@/lib/providers/gemini'
import type { V9Art } from './contracts'
import { v9Prompts } from './prompt-text'

export const nanoBananaModel = 'gemini-nano-banana-2.1'
const base = `${geminiBaseUrl}/models/${nanoBananaModel}`
const version = '2026-12-17.v9'
const formats = z.enum(['image/png', 'image/jpeg', 'image/webp'])
const image = z.strictObject({
  mediaType: formats,
  base64: z.base64().min(4)
})
export type NanoBananaImage = z.infer<typeof image>
const modelReply = z.object({
  responseId: z.string().min(1).max(200).optional().catch(undefined),
  modelVersion: z.string().min(1).max(200).optional().catch(undefined),
  candidates: z
    .array(
      z.object({
        content: z
          .object({
            parts: z.array(
              z.object({
                thought: z.boolean().optional(),
                text: z.string().optional(),
                inlineData: z
                  .object({ mimeType: formats, data: z.base64().min(4) })
                  .optional()
              })
            )
          })
          .optional()
      })
    )
    .optional(),
  usageMetadata: z
    .object({
      promptTokenCount: z.int().nonnegative(),
      candidatesTokenCount: z.int().nonnegative().default(0),
      thoughtsTokenCount: z.int().nonnegative().default(0),
      candidatesTokensDetails: z
        .array(
          z.object({ modality: z.string(), tokenCount: z.int().nonnegative() })
        )
        .optional()
        .catch(undefined)
    })
    .optional()
    .catch(undefined)
})
const ratios = new Set([
  '1:1',
  '1:4',
  '4:1',
  '1:8',
  '8:1',
  '2:3',
  '3:2',
  '3:4',
  '4:3',
  '4:5',
  '5:4',
  '9:16',
  '16:9',
  '21:9'
])
// Use the documented maximum token exposure, including a full image-priced
// output window. Settled calls use modality-specific rates from Google's usage.
const estimateMicro = Math.ceil(131_072 * 1.5 + 32_768 * 30)

export class V9ImageReservationError extends Error {
  constructor(readonly code: Extract<Reservation, { ok: false }>['code']) {
    super(`Nano Banana request stopped before dispatch (${code}).`)
  }
}

export async function checkNanoBanana(
  key = process.env.GEMINI_API_KEY,
  fetchImpl = fetch
) {
  if (!key?.trim()) return { model: nanoBananaModel, ready: false }
  try {
    const response = await fetchImpl(base, {
      headers: { 'x-goog-api-key': key.trim() },
      redirect: 'error',
      signal: AbortSignal.timeout(10000)
    })
    const ready = response.ok
    await response.body?.cancel().catch(() => undefined)
    return { model: nanoBananaModel, ready }
  } catch {
    return { model: nanoBananaModel, ready: false }
  }
}

/** The caller records this operation before dispatch. A retry is a new
 * operation with the preceding image first. Only the owned product inventory
 * is accepted here; no reference-package or competitor asset argument. */
export async function generateV9Image(
  input: {
    operationId: string
    art: V9Art['images'][number]
    owned: ReadonlyMap<string, NanoBananaImage>
    previous?: NanoBananaImage
    edit?: string
    reconcileUnreportedUsage?: boolean
  } & (
    | { tenant: string; group: AiBudgetGroup; syntheticProbe?: never }
    | { tenant: null; group?: never; syntheticProbe: true }
  ),
  deps: { ledger: BudgetLedger; key?: string; fetch?: typeof fetch }
) {
  const { art, previous, edit } = input
  const key = deps.key ?? process.env.GEMINI_API_KEY
  if (!key?.trim())
    throw new Error('Gemini image generation is missing a server credential.')
  if (
    art.mode === 'skip_css' ||
    !ratios.has(art.aspect_ratio) ||
    !!previous !== !!edit
  )
    throw new Error('Invalid Nano Banana generation or edit task.')
  const owned = art.reference_photo_ids.map((id) => {
    const photo = input.owned.get(id)
    if (!photo)
      throw new Error(
        'The art direction references a photo outside the owned inventory.'
      )
    return image.parse(photo)
  })
  if (
    art.mode === 'edit_with_reference' &&
    (!owned.length || !art.label_text.length)
  )
    throw new Error(
      'A product image edit needs owned photos and confirmed label text.'
    )
  if (art.mode !== 'edit_with_reference' && owned.length)
    throw new Error('Product photos must use the product-edit mode.')
  const references = previous ? [image.parse(previous), ...owned] : owned
  if (references.length > 14)
    throw new Error('Nano Banana accepts up to 14 reference images.')
  const suffix =
    art.mode === 'generate_prop'
      ? v9Prompts.imageSuffix.replace(
          'The image must look like a real photograph, not an illustration or a 3D render.',
          'Match the described style.'
        )
      : v9Prompts.imageSuffix
  const prompt = [
    art.prompt,
    edit &&
      `Edit the first attached image. Keep the scene and change only this issue: ${edit}`,
    art.label_text.length
      ? `Preserve the existing product label exactly as it appears in the owned photos. Verified label lines: ${art.label_text.join(' / ')}.`
      : '',
    suffix
  ]
    .filter(Boolean)
    .join('\n\n')
  const body = JSON.stringify({
    contents: [
      {
        role: 'user',
        parts: [
          ...references.map((ref) => ({
            inlineData: { mimeType: ref.mediaType, data: ref.base64 }
          })),
          { text: prompt }
        ]
      }
    ],
    generationConfig: {
      candidateCount: 1,
      responseModalities: ['IMAGE'],
      thinkingConfig: { thinkingLevel: 'MINIMAL' },
      imageConfig: { aspectRatio: art.aspect_ratio, imageSize: '2K' }
    }
  })
  if (Buffer.byteLength(body) > 20_000_000)
    throw new Error(
      'The generation request exceeds the Gemini inline-data limit.'
    )

  const budgetGroup = input.group
  // The operational probe sends one small fixed image and a short prompt.
  // Client requests retain the full documented model exposure.
  const ceiling = input.syntheticProbe ? 350_000 : estimateMicro
  const reservation = await deps.ledger.reserve({
    tenantId: input.tenant,
    operationId: input.operationId,
    budgetGroup,
    feature: 'assets',
    estimateMicro: ceiling
  })
  if (!reservation.ok) throw new V9ImageReservationError(reservation.code)

  const settle = async (
    actual: number,
    report: Pick<
      AiUsageReport,
      | 'billing'
      | 'outcome'
      | 'inputTokens'
      | 'outputTokens'
      | 'responseModel'
      | 'providerResponseId'
    >
  ) =>
    deps.ledger.settle({
      tenantId: input.tenant,
      reservationId: reservation.reservationId,
      actualMicro: actual,
      budgetGroup,
      report: {
        version: 1,
        agent: 'reference-v9-art',
        promptVersion: version,
        provider: 'gemini',
        model: nanoBananaModel,
        priceVersion: 'nano-banana-2.1-standard-2026-12-17',
        reportedCostMicro: report.billing === 'unknown' ? null : actual,
        ...report
      }
    })
  const failUnconfirmed = async (message: string): Promise<never> => {
    if (!input.reconcileUnreportedUsage && !input.syntheticProbe)
      throw new Error(`${message} The usage reservation stays held.`)
    await settle(ceiling, { billing: 'unknown', outcome: 'failed' })
    throw new Error(`${message} Usage was recorded as unconfirmed.`)
  }
  let response: Response
  try {
    response = await (deps.fetch ?? fetch)(base + ':generateContent', {
      method: 'POST',
      redirect: 'error',
      body,
      signal: AbortSignal.timeout(180000),
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': key.trim()
      }
    })
  } catch {
    return failUnconfirmed('Nano Banana did not confirm its result.')
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    if ([400, 401, 403, 404, 413, 422, 429].includes(response.status)) {
      await settle(0, { billing: 'none', outcome: 'failed' })
      throw new Error(
        `Nano Banana refused the request before generation (HTTP ${response.status}).`
      )
    }
    return failUnconfirmed(
      `Nano Banana returned HTTP ${response.status} without a confirmed result.`
    )
  }
  let result: z.infer<typeof modelReply>
  try {
    result = modelReply.parse(
      JSON.parse(await readBounded(response, 16_000_000))
    )
  } catch {
    return failUnconfirmed('Nano Banana returned unreadable evidence.')
  }
  const parts = (result.candidates ?? []).flatMap((c) => c.content?.parts ?? [])
  const generated = parts
    .filter((p) => !p.thought && p.inlineData)
    .map((p) => p.inlineData!)
  const usage = result.usageMetadata
  const details = usage?.candidatesTokensDetails ?? []
  const imageOnly =
    generated.length === 1 &&
    parts.every((part) => part.thought || (part.inlineData && !part.text))
  const exactDetails =
    usage &&
    details.reduce((sum, unit) => sum + unit.tokenCount, 0) ===
      usage.candidatesTokenCount &&
    (!generated.length ||
      details.some((unit) => unit.modality === 'IMAGE' && unit.tokenCount > 0))
  const outputMicro = exactDetails
    ? details.reduce(
        (sum, unit) =>
          sum + unit.tokenCount * (unit.modality === 'IMAGE' ? 30 : 7.5),
        0
      )
    : imageOnly && usage && usage.candidatesTokenCount > 0
      ? usage.candidatesTokenCount * 30
      : null
  const receipt = {
    outcome: generated.length === 1 ? ('ok' as const) : ('failed' as const),
    providerResponseId: result.responseId,
    responseModel: result.modelVersion
  }
  let actual: number
  if (usage && outputMicro !== null) {
    actual = Math.ceil(
      usage.promptTokenCount * 1.5 +
        usage.thoughtsTokenCount * 7.5 +
        outputMicro
    )
    await settle(actual, {
      ...receipt,
      billing: 'usage',
      inputTokens: usage.promptTokenCount,
      outputTokens: usage.candidatesTokenCount + usage.thoughtsTokenCount
    })
  } else {
    if (!input.reconcileUnreportedUsage && !input.syntheticProbe)
      throw new Error(
        'Nano Banana usage could not be verified. The reservation stays held.'
      )
    actual = ceiling
    await settle(actual, { ...receipt, billing: 'unknown' })
  }
  if (generated.length !== 1)
    throw new Error(
      'Nano Banana returned an unexpected number of final images. Usage was reconciled.'
    )
  return {
    image: { mediaType: generated[0]!.mimeType, base64: generated[0]!.data },
    costMicro: actual
  }
}
