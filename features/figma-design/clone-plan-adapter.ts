import { createHash } from 'node:crypto'
import type { Item } from '@/features/email/design-engine/blueprint'
import type { ArtworkDocument } from './artwork'
import type { BrandArchive } from './archive'
import type { CloneGateFacts, CloneGatePlan } from './clone-plan-gates'

const imageId = (src: string) => {
  const url = new URL(src)
  // Refreshed signed links still identify the same owned image.
  return createHash('sha256')
    .update(url.origin + url.pathname)
    .digest('hex')
}
/** Read the CURRENT planner's real native layers; no extra creative/model call. */
export function gatePlanFromDocument(
  document: ArtworkDocument,
  archive: BrandArchive,
  facts: CloneGateFacts
): CloneGatePlan {
  type Area = {
    images: {
      elementId: string
      src: string
      x: number
      y: number
      width: number
      height: number
      rotation: number
    }[]
    texts: {
      elementId: string
      text: string
      role: string
      x: number
      y: number
    }[]
  }
  const output: CloneGatePlan = {
    tenantId: archive.tenantId,
    sections: [],
    unresolved: []
  }
  const groups: { sectionId: string; areas: Map<string, Area> }[] =
    document.sections.map((s) => ({
      sectionId: 's' + s.ordinal,
      areas: new Map()
    }))
  if (document.margin.top)
    groups.unshift({ sectionId: 'header', areas: new Map() })
  if (document.margin.bottom + document.bottom)
    groups.push({ sectionId: 'footer', areas: new Map() })
  const areaFor = (areas: Map<string, Area>, key: string) => {
    if (!areas.has(key)) areas.set(key, { images: [], texts: [] })
    return areas.get(key)!
  }
  const artworkPaths = new Set((document.artworks ?? []).map((a) => a.path))
  const boxes = new Map<string, { x: number; y: number }>()
  const collect = (
    items: Item[],
    prefix: string,
    areas: Map<string, Area>,
    offsetX = 0,
    offsetY = 0
  ) => {
    let y = 0
    items.forEach((item, i) => {
      y += item.gapBefore
      const path = prefix + '.i' + i
      if (item.type === 'image')
        boxes.set(path, { x: offsetX + item.x, y: offsetY + y })
      if (item.type === 'row')
        item.columns.forEach((c, j) =>
          collect(
            c.items,
            path + '.c' + j,
            areas,
            offsetX + c.x,
            offsetY + y + c.y
          )
        )
      else {
        const area = areaFor(areas, prefix)
        if (item.type === 'image' && item.src && !artworkPaths.has(path))
          area.images.push({
            elementId: path,
            src: item.src,
            x: offsetX + item.x + item.width / 2,
            y: offsetY + y + item.height / 2,
            width: item.width,
            height: item.height,
            rotation: 0
          })
        if (item.type === 'text' || item.type === 'button')
          area.texts.push({
            elementId: path,
            text:
              item.type === 'text'
                ? item.runs.map((r) => r.text).join('')
                : item.label,
            role: item.role,
            x: offsetX + item.x + item.width / 2,
            y: offsetY + y + item.height / 2
          })
      }
      y += item.height
    })
  }
  document.sections.forEach((s, i) =>
    collect(
      s.items,
      's' + i,
      groups.find((g) => g.sectionId === 's' + s.ordinal)!.areas
    )
  )
  for (const artwork of document.artworks ?? []) {
    const index = /^s(\d+)/.exec(artwork.path)
    const sectionId = index
      ? 's' + document.sections[Number(index[1])]?.ordinal
      : artwork.path
    const group = groups.find((g) => g.sectionId === sectionId)
    if (!group) throw Error('clone_gate_unknown_artwork_section')
    const area = areaFor(group.areas, artwork.path)
    const origin = boxes.get(artwork.path) ?? { x: 0, y: 0 }
    artwork.layers.forEach((layer, i) => {
      const common = {
        elementId: artwork.path + '.layer' + i,
        x: origin.x + layer.x + layer.width / 2,
        y: origin.y + layer.y + layer.height / 2
      }
      if (layer.type === 'image')
        area.images.push({
          ...common,
          src: layer.src,
          width: layer.width,
          height: layer.height,
          rotation: layer.rotation
        })
      if (layer.type === 'text')
        area.texts.push({
          ...common,
          text: layer.text,
          role: layer.font.size >= 26 ? 'headline' : 'body'
        })
    })
  }
  for (const group of groups) {
    const section: CloneGatePlan['sections'][number] = {
      sectionId: group.sectionId,
      products: [],
      images: [],
      texts: []
    }
    const seenImages = new Set<string>(),
      seenProducts = new Set<string>()
    for (const area of group.areas.values()) {
      let incompleteProducts = false
      const placements = area.images.flatMap((i) => {
        const records = archive.assets.filter((a) => a.url === i.src)
        if (!records.length) {
          output.unresolved.push({
            sectionId: group.sectionId,
            reason:
              'Image ' + i.elementId + ' is not in the owned asset inventory.'
          })
          return []
        }
        if (records.every((a) => a.kind === 'logo')) return []
        // Adjacent clipped copies of one physical layer are a seam, not two product uses.
        const geometry = [i.x, i.y, i.width, i.height, i.rotation]
          .map((n) => Math.round(n * 1000) / 1000)
          .join(':')
        const imageKey = imageId(i.src) + ':' + geometry
        if (!seenImages.has(imageKey))
          section.images.push({
            elementId: i.elementId,
            imageId: imageId(i.src)
          })
        seenImages.add(imageKey)
        const candidates = [
          ...new Set(
            records.flatMap((a) =>
              a.kind === 'product'
                ? [a.id]
                : a.kind === 'cutout' && typeof a.details.productId === 'string'
                  ? [a.details.productId]
                  : []
            )
          )
        ]
        const productId = candidates.length === 1 ? candidates[0] : null
        if (
          !productId &&
          records.some((a) => a.kind === 'cutout' || a.kind === 'product')
        ) {
          incompleteProducts = true
          output.unresolved.push({
            gate: 'G2',
            sectionId: group.sectionId,
            elementId: i.elementId,
            reason:
              'Product cutout has no unique catalog link; category ' +
              (facts.evidence?.sections.find(
                (s) => s.sectionId === group.sectionId
              )?.category ?? 'unverified') +
              ' cannot be checked. Visible labels: ' +
              area.texts
                .slice(0, 3)
                .map((t) => t.text.replace(/\s+/g, ' '))
                .join(' / ')
                .slice(0, 350)
          })
        }
        if (!productId) return []
        const productKey = productId + ':' + geometry
        if (!seenProducts.has(productKey))
          section.products.push({ elementId: i.elementId, productId })
        seenProducts.add(productKey)
        return [{ ...i, productId }]
      })
      for (const t of area.texts) {
        const named = facts.products.filter((p) =>
          t.text.toLowerCase().includes(p.title.toLowerCase())
        )
        const distances = placements
          .map((p) => ({ ...p, distance: Math.hypot(p.x - t.x, p.y - t.y) }))
          .sort((a, b) => a.distance - b.distance)
        const nearest =
          distances.length === 1 ||
          (distances.length > 1 &&
            distances[1].distance - distances[0].distance > 10)
            ? distances[0]
            : null
        const productId =
          named.length === 1
            ? named[0].id
            : incompleteProducts
              ? null
              : (nearest?.productId ?? null)
        const prices = [
          ...t.text.matchAll(
            /(?:\$|\b(?:US\$|USD|EUR|GBP)\s*|[€£])\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/gi
          )
        ]
        // Percentages in exact catalog names (e.g. ingredient composition) are not discounts.
        let offerText = t.text
        for (const p of named) offerText = offerText.replaceAll(p.title, '')
        const percentages = [...offerText.matchAll(/\b(\d+(?:\.\d+)?)\s*%/g)]
        const code = /\bcode\s*:?\s*([a-z0-9_-]+)/i.exec(t.text)?.[1] ?? null
        const claim =
          /\b(?:guarantee|guaranteed|clinically|proven|award|free shipping|free gift|money.back|ends? (?:on|at)|\d+.day)\b/i.test(
            t.text
          )
            ? t.text
            : null
        const role = percentages.length
          ? 'offer'
          : t.role === 'headline'
            ? 'headline'
            : prices.length
              ? 'price'
              : !named.length && t.text.trim().split(/\s+/).length >= 5
                ? 'description'
                : 'other'
        const p = facts.products.find((p) => p.id === productId)
        const values = prices.length
          ? prices.map((price) =>
              Math.round(Number(price[1].replace(/,/g, '')) * 100)
            )
          : [null]
        values.forEach((priceMinor, i) =>
          section.texts.push({
            elementId: t.elementId + (i ? '.price' + i : ''),
            text: t.text,
            role,
            productId,
            priceMinor,
            compareAt:
              priceMinor !== null &&
              p?.compareAtMinor === priceMinor &&
              p?.priceMinor !== priceMinor,
            percent: percentages[0] ? Number(percentages[0][1]) : null,
            code,
            claim
          })
        )
        if (percentages.length > 1)
          output.unresolved.push({
            sectionId: group.sectionId,
            reason:
              'Multiple discounts in ' +
              t.elementId +
              ' need explicit offer mapping.'
          })
        if (prices.length && !productId)
          output.unresolved.push({
            sectionId: group.sectionId,
            reason:
              'Price in ' +
              t.elementId +
              ' cannot be linked unambiguously to a catalog product.'
          })
      }
    }
    output.sections.push(section)
  }
  return output
}
