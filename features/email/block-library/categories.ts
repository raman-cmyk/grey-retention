import { partsOf, textOf } from '@/features/email/design-engine/blueprint'
import type { BlockCandidate } from '@/features/email/design-engine/blocks'

// Category vocabulary is independent of the renderer's safe section kinds.
// Only these controlled labels are stored; source copy never becomes a label.
const patterns: [string, RegExp][] = [
  [
    'Frequently asked questions',
    /frequently asked|\bfaqs?\b|questions? (?:answered|you)/i
  ],
  ['Before and after', /before.{0,12}after/i],
  [
    'Comparison',
    /\bversus\b|\bvs\.?\b|compare|comparison|why we.re different/i
  ],
  [
    'Customer reviews',
    /verified (?:buyer|purchase)|\bstars\b|\brated\b|customer reviews?|testimonials?|what (?:they|customers) (?:say|think)/i
  ],
  [
    'Press mentions',
    /as seen in|featured in|in the press|press (?:loves|mentions)/i
  ],
  ['Awards', /award.winning|\bawards?\b|voted best/i],
  ['Ingredients', /\bingredients?\b|what.s inside|made with/i],
  [
    'Materials and care',
    /\bmaterials?\b|care (?:guide|instructions)|how to (?:wash|care)/i
  ],
  ['Size guide', /size (?:guide|chart)|find your (?:size|fit)|sizing/i],
  ['How it works', /how (?:it works|to use)|\bstep [123]\b|getting started/i],
  ['Benefits', /\bbenefits?\b|why you.ll love|good for you/i],
  ['Features', /\bfeatures?\b|built for|designed for/i],
  ['Founder story', /\bfounder\b|a note from|our story|how we started/i],
  ['Mission and values', /our mission|our values|we believe|our purpose/i],
  ['Sustainability', /sustainab|eco.friendly|our planet|carbon neutral/i],
  [
    'Behind the scenes',
    /behind the scenes|meet (?:the team|our team)|inside (?:our|the)/i
  ],
  ['Community', /our community|join the community|you wore|styled by you/i],
  ['Loyalty rewards', /\bloyalty\b|\brewards?\b|earn points|your points/i],
  ['Referral', /refer a friend|give .{0,12}get|\breferral\b/i],
  ['Subscription', /subscribe.{0,12}save|\bsubscription\b|auto.ship/i],
  ['Bundles', /\bbundles?\b|build your (?:own|box)|buy more.{0,12}save/i],
  ['Gift guide', /gift (?:guide|ideas)|gifts? for|perfect gift/i],
  ['Gift cards', /gift cards?|e.gift/i],
  ['Shipping', /free shipping|delivery|shipping (?:on|over|for|update)/i],
  ['Returns and guarantee', /money.back|\bguarantee\b|easy returns|risk.free/i],
  ['Back in stock', /back in stock|restock|back by popular/i],
  ['New arrivals', /new arrivals?|just (?:landed|dropped)|new collection/i],
  ['Bestsellers', /best.?sellers?|fan favou?rites?|most loved/i],
  ['Limited edition', /limited edition|exclusive drop|one.of.a.kind/i],
  [
    'Last chance',
    /last chance|ends (?:tonight|today|soon)|final (?:hours|call)|selling fast/i
  ],
  ['Discount code', /use code|your code|promo code|discount code/i],
  ['Sale', /\bsale\b|\d+\s*%\s*off|save \d|\bclearance\b/i],
  ['Event invitation', /you.re invited|join us|\brsvp\b|save the date/i],
  ['Editorial', /read (?:more|the story)|on the (?:blog|journal)|\barticle\b/i],
  ['Recipe', /\brecipe\b|\bservings\b|prep time/i],
  ['Quiz', /take (?:the|our) quiz|find your match|\bquiz\b/i],
  ['Survey', /\bsurvey\b|share your feedback|tell us what/i],
  ['Video', /watch (?:now|the|our)|play video/i],
  ['App download', /download (?:the|our) app|app store|google play/i],
  ['Store locator', /find (?:a|your|our) store|store locator|visit us/i],
  ['Social follow', /follow us|let.s connect|join us on/i]
]

export function categoryOf(block: BlockCandidate) {
  const { kind, facts } = block
  const label = (name: string, slug?: string) => ({
    key: `${kind}:${
      slug ??
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/-$/, '')
    }`,
    name
  })
  if (kind === 'header')
    return label(facts.icons ? 'Logo and navigation' : 'Logo header')
  if (kind === 'footer')
    return label(facts.icons ? 'Footer with social links' : 'Footer')
  const words = block.check.sections
    .flatMap((s) => partsOf(s.items))
    .map((p) =>
      p.type === 'text'
        ? textOf(p)
        : p.type === 'button'
          ? p.label
          : p.type === 'image'
            ? p.alt
            : ''
    )
    .join(' ')
    .slice(0, 12000)
  const semantic = patterns.find(([, pattern]) => pattern.test(words))
  if (semantic) return label(semantic[0])
  // Unrecognized sections create a structural category, rather than being
  // discarded or forced into one of twenty semantic types. Counts are real.
  const images = facts.photos.length
  const layout = [
    facts.columns > 1 ? `${facts.columns} columns` : null,
    images ? `${images} ${images === 1 ? 'image' : 'images'}` : null,
    facts.products ? `${facts.products} products` : null,
    facts.buttons
      ? `${facts.buttons} ${facts.buttons === 1 ? 'button' : 'buttons'}`
      : null,
    facts.code ? 'code' : null
  ].filter(Boolean)
  const base: Record<BlockCandidate['kind'], string> = {
    header: 'Header',
    hero: 'Hero',
    text: 'Text',
    image: 'Image',
    button: 'Call to action',
    product_grid: 'Product grid',
    columns: 'Columns',
    offer: 'Offer',
    social: 'Social',
    footer: 'Footer',
    mixed: 'Composition'
  }
  return label(layout.length ? layout.join(' · ') : base[kind])
}
