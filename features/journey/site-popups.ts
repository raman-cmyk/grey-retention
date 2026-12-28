import { parseFragment, type DefaultTreeAdapterMap } from 'parse5'
import { z } from 'zod'
import { readPages } from '@/lib/providers/klaviyo/catalog'
import {
  KlaviyoError,
  type KlaviyoClient
} from '@/lib/providers/klaviyo/client'
import { readFormStats, type FormStats } from '@/features/popups/form-stats'

/**
 * FLOW-110: the popups a visitor meets on the store's website, read from
 * the store's own Klaviyo (read only). What was not read is never called
 * "no popup".
 */

/** A live Klaviyo form that opens over the page. */
export type KlaviyoPopup = {
  id: string
  name: string
  /** The first words a shopper reads in it. */
  says: string | null
  /** Opens only from the "Notify me" button of a sold-out product. */
  backInStock: boolean
  /** The last 30 days; null when Klaviyo gave no numbers. */
  stats: FormStats | null
}
export type KlaviyoPopups = {
  popups: KlaviyoPopup[]
  /** Sign-up forms in the account that are not live. */
  off: number
  /** Every form was read: nothing here means there is nothing. */
  complete: boolean
}

export type SitePopup = {
  id: string
  from: 'klaviyo' | 'gros'
  name: string
  says: string | null
  stats: FormStats | null
}
export type SitePopups = {
  /** Popups that open for visitors now. */
  live: SitePopup[]
  /** On in GROS, but the website has never asked for it. */
  waiting: SitePopup[]
  /** Live "Notify me" forms: a popup only after a click. */
  backInStock: string[]
  off: number
  /** Popup apps the website loads, by name: a hint, not proof. */
  tools: string[]
  /** The website's home page was opened. */
  site: boolean
  /** Why "no popup" cannot be said; null when everything was read. */
  unread: { reason: string; settings: boolean } | null
}

export const formsPath = '/api/forms?fields[form]=name,status&page[size]=100'
export const formDefinitionPath = (id: string) =>
  `/api/forms/${id}?fields[form]=definition`
const maxFormPages = 5
/** Klaviyo allows a few of these a second; a store has one or two live. */
const maxLive = 12

const formRecord = z.object({
  id: z.string().regex(/^[A-Za-z0-9]{1,32}$/),
  attributes: z.object({ name: z.string().nullish(), status: z.string() })
})
const block = z.object({
  type: z.string(),
  properties: z.object({ content: z.string().nullish() }).nullish()
})
const definitionAnswer = z.object({
  data: z.object({
    attributes: z.object({
      definition: z.object({
        versions: z.array(
          z.object({
            type: z.string(),
            status: z.string(),
            specialties: z.array(z.string()).nullish(),
            triggers: z.array(z.object({ type: z.string() })).nullish(),
            // Only its words come from here: an unknown shape has none.
            steps: z.unknown()
          })
        )
      })
    })
  })
})
const stepsShape = z.array(
  z.object({
    columns: z.array(
      z.object({ rows: z.array(z.object({ blocks: z.array(z.unknown()) })) })
    )
  })
)
const overThePage = new Set(['popup', 'flyout', 'full_page'])

type Node = DefaultTreeAdapterMap['node']
const wordsIn = (node: Node): string =>
  'value' in node
    ? node.value
    : 'childNodes' in node
      ? node.childNodes.map(wordsIn).join(' ')
      : ''

/** The first words of a popup's first step. */
function firstWords(steps: unknown): string | null {
  const read = stepsShape.safeParse(steps)
  const first = read.success ? read.data[0] : undefined
  for (const raw of first?.columns.flatMap((c) =>
    c.rows.flatMap((r) => r.blocks)
  ) ?? []) {
    const b = block.safeParse(raw)
    const html = b.success ? b.data.properties?.content : null
    if (!html) continue
    const words = wordsIn(parseFragment(html)).replace(/\s+/g, ' ').trim()
    if (words) return words.length > 90 ? `${words.slice(0, 89)}…` : words
  }
  return null
}

/** One live form: what visitors get from it, `none` when it is no popup. */
export function parsePopup(
  body: unknown
): Pick<KlaviyoPopup, 'says' | 'backInStock'> | 'none' | 'unknown' {
  const read = definitionAnswer.safeParse(body)
  if (!read.success) return 'unknown'
  const live = read.data.data.attributes.definition.versions.filter(
    (v) => v.status === 'live'
  )
  if (!live.length) return 'unknown'
  const over = live.filter((v) => overThePage.has(v.type))
  if (!over.length) return 'none'
  const forProduct = (v: (typeof over)[number]) =>
    !!v.specialties?.includes('BACK_IN_STOCK') ||
    (!!v.triggers?.length &&
      v.triggers.every((t) => t.type === 'back_in_stock'))
  // An A/B test has more than one live version: any that opens counts.
  const opens = over.find((v) => !forProduct(v))
  return {
    says: firstWords((opens ?? over[0]!).steps),
    backInStock: !opens
  }
}

/** The account's live popups. A refusal of the whole list is thrown. */
export async function readKlaviyoPopups(
  client: KlaviyoClient,
  more: () => boolean
): Promise<KlaviyoPopups> {
  const list = await readPages(
    client,
    formsPath,
    'forms:read',
    maxFormPages,
    more,
    (body) => {
      const records = body.data.flatMap((raw) => {
        const f = formRecord.safeParse(raw)
        return f.success ? [f.data] : []
      })
      return { records, skipped: body.data.length - records.length }
    }
  )
  const live = list.records.filter((f) => f.attributes.status === 'live')
  let complete = list.complete && list.skipped === 0 && live.length <= maxLive
  const popups: KlaviyoPopup[] = []
  // One at a time: Klaviyo allows few of these a second.
  for (const f of live.slice(0, maxLive)) {
    if (!more()) {
      complete = false
      break
    }
    try {
      const one = parsePopup(
        await client.get(formDefinitionPath(f.id), 'forms:read')
      )
      if (one === 'unknown') complete = false
      else if (one !== 'none')
        popups.push({
          id: f.id,
          name: f.attributes.name?.trim().slice(0, 120) || 'Klaviyo popup',
          ...one,
          stats: null
        })
    } catch (error) {
      if (error instanceof KlaviyoError && error.kind === 'bad_key') throw error
      complete = false
    }
  }
  const stats =
    popups.length && more()
      ? await readFormStats(
          client,
          popups.map((p) => p.id)
        )
      : new Map<string, FormStats>()
  return {
    popups: popups.map((p) => ({ ...p, stats: stats.get(p.id) ?? null })),
    off: list.records.length - live.length,
    complete
  }
}
