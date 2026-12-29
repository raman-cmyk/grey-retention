export type CampaignDesign = {
  id: string
  subject: string
  source: string
  channel: 'email_design' | 'email_text'
  html: string | null
  text: string
  /** Found for another holiday, or kind of email, than the one asked for. */
  otherHoliday?: true
}
export type DesignSearchResult = {
  items: CampaignDesign[]
  error: string | null
}

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
const groups = [
  ['drop', 'launch', 'arrival', 'arrivals', 'new', 'reveal'],
  ['restock', 'restocked', 'stock', 'back'],
  ['sale', 'discount', 'off', 'offer'],
  ['founder', 'letter', 'note', 'story'],
  ['bestseller', 'bestsellers', 'favourite', 'favorites', 'popular']
]
const ignored = new Set([
  'a',
  'an',
  'the',
  'for',
  'of',
  'with',
  'and',
  'email',
  'campaign',
  'design',
  'template',
  'product',
  'me',
  'show',
  'i',
  'want'
])

/** Rank real library metadata, with common campaign-language synonyms. */
export function designScore(query: string, subject: string, text: string) {
  const words = (s: string) => normalize(s).match(/[\p{L}\p{N}]+/gu) ?? []
  const terms = [...new Set(words(query))].filter((t) => !ignored.has(t))
  if (!terms.length) return 1
  const title = new Set(words(subject))
  const body = new Set(words(text.slice(0, 12000)))
  let matched = 0
  let score = 0
  for (const term of terms) {
    const options = groups.find((g) => g.includes(term)) ?? [term]
    if (options.some((t) => title.has(t))) {
      score += 4
      matched++
    } else if (options.some((t) => body.has(t))) {
      score++
      matched++
    }
  }
  return matched ? score + matched / terms.length : 0
}
