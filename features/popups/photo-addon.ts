/**
 * POP-IMG-102: catalog items that are not a physical product a popup
 * should show: shipping protection and insurance apps (Route, Navidium,
 * ShipInsure, Corso, Seel, "package protection"), gift cards, tips and
 * donations, priority processing, warranty and protection plans, free
 * gifts and samples, gift wrap. Their main image is usually an icon, and
 * they rank as "best sellers" only because they are added to many orders.
 *
 * Whole phrases on the product's title and its address (handle), never a
 * single common word: "Mulberry Silk Bonnet", "Route 66 Sun Protection
 * Lotion", "Charity Bracelet", "Hair Care Plan Bundle" and "Lifetime
 * Warranty Backpack" are real products. Also a free item, and an item far
 * cheaper than the store's usual price that sells with a very large share
 * of orders (shipping protection at 2.98 in a store whose median price is
 * 40, sold with most orders). A cheap real best seller (a lip balm, hair
 * ties) stays. Pure.
 */

/** Apps that sell shipping protection, followed by what they sell. */
const protectionApps =
  /\b(route|corso|seel|onward|redo|xcover|clyde|mulberry|extend)[- ]((shipping|package|order|delivery|parcel|purchase|returns?|product)[- ])?(protection|insurance|guarantee|coverage|care)\b/i

const addOnPhrases = [
  /\b(navidium|shipinsure|ship insure)\b/i,
  protectionApps,
  /\b(package|shipping|shipment|order|delivery|parcel|purchase|checkout)[- ](protection|insurance|guarantee|coverage)\b/i,
  /\b(green|carbon|climate)[- ](shipping|offset|neutral)\b/i,
  /\bworry[- ]free (purchase|delivery|shipping|returns?)\b/i,
  // Gift cards.
  /\b(e-?gift|digital gift|gift) ?(cards?|certificates?|vouchers?)\b/i,
  // Tips: a tip as the item itself.
  /^\s*tips?\s*$/i,
  /\b(add a tip|leave a tip|tip jar|driver tip|tips? (for|to) (the |our )?(team|staff|driver|crew))\b/i,
  // Donations: a donation as the item itself, never a product that
  // supports a charity.
  /^\s*(make an? |add an? |leave an? |optional |one[- ]time )?donations?\b/i,
  /\bdonations? (to|for)\b/i,
  // Processing, plans, wrapping, freebies, fees.
  /\b(priority|rush|express|expedited|fast[- ]?track) (processing|handling|production|dispatch)\b/i,
  /\b(extended (warranty|protection)|warranty plans?|protection plans?|(accident(al)?|product|device|purchase|extended) care plans?)\b/i,
  /\bgift ?wrap(ping)?\b/i,
  /\bfree (gift|sample|samples|item)\b/i,
  /\b(shipping insurance|surcharge|handling fee|service fee|processing fee)\b/i,
  /^\s*(order |custom order |security )?deposit\b/i
]

export type CatalogFacts = {
  title?: string | null
  /** The product page's address (its handle often names the add-on). */
  url?: string | null
  /** The price in major units (e.g. 2.98), when known. */
  price?: number | null
  /**
   * Its price as a share of the store's median price (0.07 = 7%), when the
   * store has enough priced products to tell.
   */
  priceVsMedian?: number | null
  /**
   * Its units sold (90 days) as a share of all OTHER products' units sold
   * (0.5 = it sold half as many as everything else together): a very
   * large share means it rides along with most orders.
   */
  unitsVsOthers?: number | null
}

/** Cheaper than this share of the store's median price … */
export const addOnPriceShare = 0.12
/** … and selling at least this share of everything else's units. */
export const addOnUnitsShare = 0.35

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
  for (const words of [p.title ?? '', handleWords(p.url)])
    if (words && addOnPhrases.some((re) => re.test(words))) return true
  if (p.price != null && Number.isFinite(p.price) && p.price <= 0) return true
  return (
    p.priceVsMedian != null &&
    p.unitsVsOthers != null &&
    p.priceVsMedian < addOnPriceShare &&
    p.unitsVsOthers >= addOnUnitsShare
  )
}
