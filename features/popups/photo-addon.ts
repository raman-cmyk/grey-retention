/**
 * POP-IMG-102: catalog items that are not a physical product a popup
 * should show: shipping protection and insurance apps (Route, Navidium,
 * ShipInsure, Corso, Seel, "package protection"), gift cards, tips and
 * donations, priority processing, warranties and protection plans, free
 * gifts and samples, gift wrap. Their main image is usually an icon, and
 * they rank as "best sellers" only because they are added to many orders.
 * Whole-word matching on the product's title and its address (handle).
 * Also a free item, and a very cheap item that sells like an add-on (at
 * most 3 in the store's currency and among the top 10 sellers). Pure.
 */

const addOnWords = [
  // Shipping protection and insurance apps and their usual names.
  /\b(navidium|shipinsure|ship insure|extend protection)\b/i,
  /\b(route|corso|seel|onward|redo|xcover|clyde|mulberry)\b.*\b(protection|insurance|shipping|guarantee|worry[- ]free|coverage|warranty)\b/i,
  /\b(package|shipping|shipment|order|delivery|parcel|purchase|checkout)[- ](protection|insurance|guarantee|coverage)\b/i,
  /\b(green|carbon|climate)[- ](shipping|offset|neutral)\b/i,
  /\bworry[- ]free (purchase|delivery|shipping)\b/i,
  // Gift cards, tips and donations.
  /\b(e-?gift|digital gift|gift) ?(cards?|certificates?|vouchers?)\b/i,
  /\b(add a tip|leave a tip|tip jar|tip for|driver tip|tips? (for|to) (the )?(team|staff|driver))\b/i,
  /\b(donations?|donate|charity)\b/i,
  // Processing, warranties, wrapping, freebies.
  /\b(priority|rush|express|expedited|fast[- ]?track) (processing|handling|production|dispatch)\b/i,
  /\b(warrant(y|ies)|protection plan|extended (protection|warranty)|care plan)\b/i,
  /\bgift ?wrap(ping)?\b/i,
  /\bfree (gift|sample|samples|item)\b/i,
  /\b(insurance|surcharge|handling fee|service fee|deposit)\b/i
]

export type CatalogFacts = {
  title?: string | null
  /** The product page's address (its handle often names the add-on). */
  url?: string | null
  /** The price in major units (e.g. 2.98), when known. */
  price?: number | null
  /** 1 for the best seller; null when it did not sell. */
  bestsellerRank?: number | null
}

const handleWords = (url: string | null | undefined) => {
  if (!url) return ''
  try {
    const path = decodeURIComponent(new URL(url).pathname)
    return path.split('/').pop()?.replace(/[-_]+/g, ' ') ?? ''
  } catch {
    return ''
  }
}

/** Not a physical product for a popup's picture. */
export function isAddOn(p: CatalogFacts): boolean {
  const words = `${p.title ?? ''} | ${handleWords(p.url)}`
  if (addOnWords.some((re) => re.test(words))) return true
  if (p.price != null && Number.isFinite(p.price)) {
    if (p.price <= 0) return true
    if (p.price <= 3 && p.bestsellerRank != null && p.bestsellerRank <= 10)
      return true
  }
  return false
}
