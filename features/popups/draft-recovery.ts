import { z } from 'zod'
import { parseContent, questionLimits, type PopupContent } from './content'
import { slotDefaults } from './slots'

/** This tab's unsaved work is useful briefly, never as an alternate saved revision. */
export const popupDraftTtlMs = 24 * 60 * 60 * 1_000
const maxDraftBytes = 128_000
const scopeSchema = z.object({
  popupId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  revision: z.number().int().positive(),
  templateVersion: z.number().int().positive()
})
export type PopupDraftScope = z.infer<typeof scopeSchema>
export type PopupDraft = {
  name: string
  content: PopupContent
  origins: string
  include: string
  exclude: string
}
type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const draftSchema = z.object({
  name: z.string().max(80),
  content: z
    .object({
      values: z.record(z.string(), z.string()),
      sources: z.record(z.string(), z.string()),
      display: z.record(z.string(), z.unknown()),
      questions: z.array(z.unknown()),
      origins: z.array(z.string()),
      fontFaces: z.array(z.unknown()),
      offer: z.unknown(),
      list: z.unknown(),
      sms: z.unknown()
    })
    .passthrough(),
  origins: z.string().max(20_000),
  include: z.string().max(20_000),
  exclude: z.string().max(20_000)
})
const snapshotSchema = z.object({
  version: z.literal(1),
  scope: scopeSchema,
  savedAt: z.number().int().nonnegative(),
  draft: draftSchema
})

export const popupDraftKey = (scope: PopupDraftScope) =>
  `gros-popup-draft:1:${scope.popupId}:${scope.revision}:${scope.templateVersion}`

const browserStorage = () =>
  typeof window === 'undefined' ? null : window.sessionStorage

const looseQuestions = z
  .array(z.object({ text: z.string(), options: z.array(z.string()) }))
  .max(questionLimits.questions)
const looseHeadings = z.record(z.string(), z.string().max(2_000))

/**
 * The checked content, with the owner's own words back where a check stopped
 * them: a half-typed question or link is still his work. Saving checks again.
 */
function asTyped(input: unknown): PopupContent {
  const { content, problems } = parseContent(input)
  if (!problems.length) return content
  const raw = input as Record<string, unknown>
  const stopped = new Set(problems.map((p) => p.field))
  const values: Record<string, string> = { ...content.values }
  for (const [slot, value] of Object.entries(
    raw.values as Record<string, string>
  ))
    if (slot in slotDefaults && stopped.has(slot)) values[slot] = value
  const questions = looseQuestions.safeParse(raw.questions)
  const headings = looseHeadings.safeParse(
    (raw.visitors as { headings?: unknown } | undefined)?.headings
  )
  // The rules are checked as one: keep each that has the right shape.
  const display: Record<string, unknown> = { ...content.display }
  for (const [key, value] of Object.entries(
    raw.display as Record<string, unknown>
  )) {
    const kind = typeof display[key]
    if (key === 'include' || key === 'exclude' || key === 'hideFrom') {
      if (z.array(z.string()).safeParse(value).success) display[key] = value
    } else if (
      kind === 'undefined'
        ? typeof value === 'string' || typeof value === 'boolean'
        : typeof value === kind
    )
      display[key] = value
  }
  return {
    ...content,
    values: values as PopupContent['values'],
    display: display as PopupContent['display'],
    ...(stopped.has('questions') && questions.success
      ? { questions: questions.data }
      : {}),
    ...(stopped.has('heading') && headings.success
      ? { visitors: { ...content.visitors, headings: headings.data } }
      : {})
  }
}

function checkedDraft(input: unknown): PopupDraft | null {
  const checked = draftSchema.safeParse(input)
  if (!checked.success) return null
  return { ...checked.data, content: asTyped(checked.data.content) }
}

/** True only after the exact recovery copy can be read back from this tab. */
export function keepPopupDraft(
  scope: PopupDraftScope,
  draft: PopupDraft,
  storage?: DraftStorage,
  now = Date.now()
): boolean {
  try {
    if (!scopeSchema.safeParse(scope).success) return false
    const checked = checkedDraft(draft)
    if (!checked) return false
    const target = storage ?? browserStorage()
    if (!target) return false
    const value = JSON.stringify({
      version: 1,
      scope,
      savedAt: now,
      draft: checked
    })
    if (value.length > maxDraftBytes) return false
    const key = popupDraftKey(scope)
    target.setItem(key, value)
    return target.getItem(key) === value
  } catch {
    return false
  }
}

/** A newer server revision or template can never be overwritten by local recovery. */
export function restorePopupDraft(
  scope: PopupDraftScope,
  storage?: DraftStorage,
  now = Date.now()
): PopupDraft | null {
  try {
    if (!scopeSchema.safeParse(scope).success) return null
    const target = storage ?? browserStorage()
    const key = popupDraftKey(scope)
    const value = target?.getItem(key)
    if (!value || value.length > maxDraftBytes) return null
    const saved = snapshotSchema.safeParse(JSON.parse(value))
    if (
      !saved.success ||
      popupDraftKey(saved.data.scope) !== key ||
      saved.data.savedAt > now ||
      now - saved.data.savedAt >= popupDraftTtlMs
    ) {
      target?.removeItem(key)
      return null
    }
    return checkedDraft(saved.data.draft)
  } catch {
    return null
  }
}

export function clearPopupDraft(
  scope: PopupDraftScope,
  storage?: DraftStorage
) {
  try {
    ;(storage ?? browserStorage())?.removeItem(popupDraftKey(scope))
  } catch {
    // A stale entry belongs to the old revision and cannot replace the saved one.
  }
}

/** Next.js may reject a previous build's action before our server code runs. */
export function stalePopupAction(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return (
    error.name === 'UnrecognizedActionError' ||
    /(?:Server Action .*?(?:was not found|not found)|Failed to find Server Action)/i.test(
      error.message
    )
  )
}

/** Next.js moves to another page by throwing: a sign-in, a new copy. */
export const isRedirect = (error: unknown) =>
  String((error as { digest?: unknown } | null)?.digest).startsWith(
    'NEXT_REDIRECT'
  )
