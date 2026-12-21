import type { DesignPhoto } from '@/features/photo-tags/tags'

/**
 * DES-V2-001: a contact sheet of the brand's photos, so the planner sees
 * them (until now it only read their tags). Each photo is labelled with the
 * id the planner writes (P3, C1). At most `maxSheetPhotos`, chosen for
 * variety: people and lifestyle first, then clean product shots (at most
 * two per product), then the rest, then cut-outs.
 */
export const maxSheetPhotos = 15

export type SheetPhoto = { id: string; url: string; label: string }

const order = (p: DesignPhoto) =>
  p.kind === 'cutout'
    ? 5
    : p.people || p.kind === 'lifestyle' || p.kind === 'model'
      ? 0
      : p.kind === 'ugc' || p.kind === 'group'
        ? 1
        : p.kind === 'packshot'
          ? 2
          : p.kind === 'not_checked'
            ? 4
            : 3

export function sheetPhotos(
  photos: readonly DesignPhoto[],
  /** Cut-out placeholder address → its real (signed) link, to draw it. */
  cutoutLinks: Readonly<Record<string, string>> = {}
): SheetPhoto[] {
  const perProduct = new Map<string, number>()
  const out: SheetPhoto[] = []
  const sorted = photos
    .map((p, i) => ({ p, i }))
    .sort((a, b) => order(a.p) - order(b.p) || a.i - b.i)
  for (const { p } of sorted) {
    if (out.length >= maxSheetPhotos) break
    const url = p.kind === 'cutout' ? cutoutLinks[p.url] : p.url
    if (!url) continue
    const product = p.product?.id
    if (product && order(p) >= 2 && p.kind !== 'cutout') {
      const n = perProduct.get(product) ?? 0
      if (n >= 2) continue
      perProduct.set(product, n + 1)
    }
    out.push({
      id: p.id,
      url,
      label: `${p.id} · ${p.kind === 'not_checked' ? 'not checked' : p.kind}`
    })
  }
  return out
}

const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!
  )

/** The sheet as a page: three photos a row, each shown whole, with its id. */
export function contactSheetHtml(photos: readonly SheetPhoto[]) {
  const cells = photos.map(
    (p) =>
      `<td style="width:200px;padding:6px;vertical-align:top;text-align:center"><div style="width:188px;height:188px;background-color:#eeeeee;display:flex;align-items:center;justify-content:center"><img src="${escape(p.url)}" alt="" style="width:188px;height:188px;object-fit:contain;display:block"></div><div style="font:700 18px/24px Arial,sans-serif;color:#111111;padding-top:4px">${escape(p.label)}</div></td>`
  )
  const rows: string[] = []
  for (let i = 0; i < cells.length; i += 3)
    rows.push(`<tr>${cells.slice(i, i + 3).join('')}</tr>`)
  return `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background-color:#ffffff"><table role="presentation" width="600" cellspacing="0" cellpadding="0">${rows.join('')}</table></body></html>`
}
