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

/** CAMP-SEQ-PLAN-001: what a sequence can take its designs from. */
export type SequenceDesigns = {
  /** From followed brands, brands in his niche and the email library. */
  found: CampaignDesign[]
  /** The pack of real emails he chose; null for a simple style or none. */
  pack: {
    name: string
    emails: {
      id: string
      title: string
      thumb: string | null
      htmlPreview: string | null
      /** Its name and labels, to find the one that fits a message. */
      about: string
      quality: number
    }[]
  } | null
}

/**
 * GROS's own choice for each designed email: one that fits this sequence,
 * else one from his design pack, else any other he may use. No design twice
 * while another of the same kind is left.
 */
export function pickDesigns(
  emails: { key: number; about: string }[],
  { found, pack }: SequenceDesigns,
  followed: { id: string; subject: string | null; html: string | null }[],
  taken: Iterable<string> = []
) {
  const others = followed
    .filter(({ html, id }) => html && !found.some((f) => f.id === id))
    .map(({ id, subject }) => ({ id, about: subject ?? '' }))
  const fits = found.filter((f) => !f.otherHoliday)
  const rest = found.filter((f) => f.otherHoliday)
  const named = ({ id, subject }: CampaignDesign) => ({ id, about: subject })
  const used = new Set(taken)
  const picks: Record<number, string> = {}
  for (const { key, about } of emails) {
    const score = (text: string) => designScore(about, text, '')
    const tiers = [
      [...fits.map(named), ...others.filter((o) => score(o.about) > 0)],
      (pack?.emails ?? []).map((email) => ({
        id: email.id,
        about: email.about,
        bonus: email.quality / 1000
      })),
      [...rest.map(named), ...others]
    ].map((tier) =>
      tier
        .map((d) => ({
          id: d.id,
          score: score(d.about) + ('bonus' in d ? Number(d.bonus) : 0)
        }))
        .sort((a, b) => b.score - a.score)
    )
    const next = tiers.flat().find(({ id }) => !used.has(id)) ?? tiers.flat()[0]
    if (!next) continue
    picks[key] = next.id
    used.add(next.id)
  }
  return picks
}
