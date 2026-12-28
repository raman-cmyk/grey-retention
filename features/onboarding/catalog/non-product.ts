/**
 * ONB-202: things a store lists as products that are not goods: package or
 * shipping protection, gift cards, tips, donations, fees, warranties. They
 * often sell the most units, and an email must never promote one.
 *
 * Read from the title (the catalog keeps no product type; `type` is used
 * when a caller knows it). A real product wins any doubt: the add-on's name
 * must be what the title is about, so "Gift Card Holder", "Candle with Gift
 * Card" and "Sun Protection Cream" stay products.
 */

/** Words allowed right after an add-on's name ("Gift Card for Him"). */
const tailWords =
  /^(?:add-?on|by|certificate|cover|coverage|credit|digital|e-?mail|fee|fees|for|from|from the|insurance|on|online|only|order|orders|plan|plans|plus|policy|premium|service|standard|to|upgrade|usd|value|via|voucher|worth)\b/
/** Goods: with one of these after the name, the title is a thing to ship. */
const goods =
  /\b(?:bags?|box(?:es)?|cases?|display|envelopes?|holders?|kits?|labels?|mailers?|pack|packs|pouch(?:es)?|set|sets|sleeves?|stand|stickers?|tins?|wallets?|\d+\s?(?:pcs|pieces|ct))\b/

/** What follows the name leaves it the head of the title. */
function endsThere(rest: string) {
  if (goods.test(rest)) return false
  const tail = rest.trim()
  // Nothing, an amount or a separator ("- $50", "(Digital)", ": Small").
  return !tail || !/^[\p{L}]/u.test(tail) || tailWords.test(tail)
}

/** The name anywhere, unless it only comes along with a product before it. */
const named = (name: RegExp, together: RegExp) => (title: string) => {
  const found = name.exec(title)
  return (
    !!found &&
    !together.test(title.slice(0, found.index)) &&
    endsThere(title.slice(found.index + found[0].length))
  )
}

const withIt = /\b(?:with|plus|includes?|including|incl)\b|\+/
const andIt = /\b(?:with|plus|and|includes?|including|incl)\b|[+&]/

const giftCard = named(
  /\b(?:e-?\s?)?gift\s?-?(?:cards?|certificates?|vouchers?)\b|\be-?vouchers?\b|\bgeschenk(?:gutschein|karte)n?\b|\bcartes?[ -]cadeaux?\b|\btarjetas? (?:de )?regalo\b|\bcadeau(?:bon|kaart)\b/,
  andIt
)
const protection = named(
  /\b(?:package|parcel|shipping|shipment|delivery|order|checkout|purchase|transit|returns?)(?: (?:protection|insurance|assurance|coverage|guarantee))+\b/,
  withIt
)
const plan = named(
  /\b(?:extended|product|device|accident(?:al)?|damage|\d+[ -]?(?:years?|yrs?|months?)) protection plans?\b|\bextended warrant(?:y|ies)\b|\bwarranty extension\b/,
  withIt
)

/** Titles that are an add-on only as a whole, after amounts are taken out. */
const whole = [
  // A tip or a donation.
  /^(?:(?:add|leave|give) )?(?:an? )?(?:tips?|gratuity)(?: (?:for|to) (?:(?:the|our|your) )?(?:[a-z]+ )?(?:us|team|crew|staff|drivers?|baristas?|packers?|makers?|artists?))?$/,
  /^(?:(?:add|make|give) )?(?:an? )?(?:(?:charity|charitable|optional|monthly|one[ -]time|carbon offset) )?donations?(?: (?:for|to) .+)?$/,
  /^donate(?: (?:for|to) .+)?$/,
  // Carbon neutral shipping.
  /^(?:carbon|climate)[ -](?:neutral|offset|free)(?: (?:shipping|delivery|order|shipment))?$/,
  // Shipping itself, and fees.
  /^(?:(?:free|express|expedited|priority|standard|rush|overnight|next[ -]day|same[ -]day|international|domestic|additional|extra|local) )*(?:shipping|delivery|postage)(?: (?:and|&) (?:handling|delivery|returns?))?(?: (?:fees?|charges?|costs?|surcharge|upgrade))?$/,
  /^(?:(?:rush|priority|express) )(?:processing|handling|production)(?: fee)?$/,
  /^(?:(?:order|small order|rush|service|handling|processing|restocking|customs|return|exchange|setup|installation|payment|convenience) )+(?:fees?|charges?|surcharge)$/,
  // Warranties and protection sold alone.
  /^(?:(?:lifetime|limited|additional|product|\d+[ -]?(?:years?|yrs?|months?)) )*warrant(?:y|ies)(?: plan)?$/,
  /^protection plan$/,
  // Store credit and wrapping.
  /^store credits?$/,
  /^(?:add )?gift[ -]?wrap(?:ping)?(?: service)?$/
]

/** Lower case, one space, without trademark signs. */
const plain = (value: string) =>
  value
    .replace(/[™®©]/g, '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

/** Without amounts and the marks around them: "Tip - $5" is "tip". */
const withoutAmounts = (title: string) =>
  title
    .replace(
      /(?:usd|eur|gbp|aud|cad|[$£€¥])\s?\d[\d.,]*|\d[\d.,]*\s?[%$£€¥]/g,
      ' '
    )
    .replace(/[()[\]:!+*–—|]| -+ | -+$|^-+ /g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

function isAddOn(value: string) {
  const title = plain(value)
  if (!title) return false
  const bare = withoutAmounts(title)
  return (
    giftCard(title) ||
    protection(title) ||
    plan(title) ||
    whole.some((pattern) => pattern.test(bare))
  )
}

/** Whether a listed "product" is an add-on that must never be promoted. */
export function isNonProduct(p: {
  title: string
  type?: string | null
}): boolean {
  return isAddOn(p.title) || (!!p.type && isAddOn(p.type))
}
