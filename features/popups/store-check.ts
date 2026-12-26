import type { KlaviyoClient } from '@/lib/providers/klaviyo/client'

/**
 * POP-UX-201: the look at the store before a popup goes live. Pure rules:
 * is the GROS line in the page, and which other popup tools does the page
 * load. A tool on the page is a hint, never proof that it shows a popup,
 * and the owner is told exactly that.
 */

const tools: readonly [name: string, pattern: RegExp][] = [
  ['Privy', /(?:widget|promotions)\.privy\.com/i],
  ['Justuno', /(?:cdn|my)\.(?:justuno|jst\.ai)[./]/i],
  ['OptinMonster', /\ba\.(?:omappapi|optmnstr|opmnstr)\.com/i],
  ['Wisepops', /\bwisepops\.(?:com|net)/i],
  ['Alia', /\balia(?:popups|-cloudflare|-prod)\b/i],
  ['OptiMonk', /\boptimonk\.com/i],
  ['Poptin', /\bcdn\.popt\.in/i],
  ['Sleeknote', /\bsleeknote\.com/i],
  ['Wheelio', /\bwheelio/i],
  ['Attentive', /\bcdn\.attn\.tv/i]
]

/** The popup tools a page loads, by name. */
export function popupToolsIn(html: string): string[] {
  const sources = [
    ...html.matchAll(/<(?:script|link|iframe)\b[^>]*>/gi),
    ...html.matchAll(/<script\b[^>]*>([\s\S]{0,4000}?)<\/script>/gi)
  ]
    .map((m) => m[0])
    .join('\n')
  return tools.filter(([, p]) => p.test(sources)).map(([name]) => name)
}

/** Is this store's own GROS line in the page? */
export function hasGrosLine(html: string, storeId: string): boolean {
  return (
    /<script\b[^>]*\/api\/popups\/v1\/embed/i.test(html) &&
    html.includes(storeId)
  )
}

/** The home page plus one collection and one product it links to. */
export function pagesToOpen(html: string, home: string): string[] {
  const out: string[] = []
  for (const kind of ['collections', 'products']) {
    const link = new RegExp(
      `<a\\b[^>]*href=["']([^"'#?]*/${kind}/[^"'#?]+)`,
      'i'
    ).exec(html)?.[1]
    if (!link) continue
    try {
      const url = new URL(link, home)
      if (url.host === new URL(home).host) out.push(url.href)
    } catch {
      // Not a link GROS can open.
    }
  }
  return out
}

export type LivePopupForm = { id: string; name: string }

const idShape = /^[A-Za-z0-9]{1,32}$/
type Page = {
  data?: { id?: unknown; attributes?: Record<string, unknown> }[]
}

/** Klaviyo's own forms that are live and open over the page. */
export async function livePopupForms(
  client: Pick<KlaviyoClient, 'get'>
): Promise<LivePopupForm[]> {
  const live = (await client.get(
    `/api/forms?filter=${encodeURIComponent('equals(status,"live")')}&fields[form]=name,status&page[size]=20`,
    'forms:read'
  )) as Page
  const forms = (live.data ?? []).flatMap((f) =>
    typeof f.id === 'string' && idShape.test(f.id)
      ? [{ id: f.id, name: String(f.attributes?.name ?? 'Klaviyo popup') }]
      : []
  )
  // One at a time: Klaviyo allows three of these reads a second.
  const over: LivePopupForm[] = []
  for (const f of forms.slice(0, 8)) {
    const versions = (await client.get(
      `/api/forms/${f.id}/form-versions?filter=${encodeURIComponent('equals(status,"live")')}&fields[form-version]=form_type,status`,
      'forms:read'
    )) as Page
    if (
      (versions.data ?? []).some((v) =>
        ['popup', 'full_page', 'flyout'].includes(
          String(v.attributes?.form_type ?? '')
        )
      )
    )
      over.push({ id: f.id, name: f.name.slice(0, 80) })
  }
  return over
}
