import type { CampaignFormat } from './contracts'
import type {
  EmailType,
  Industry,
  OfferType,
  Season
} from '@/features/intelligence/taxonomy'

/**
 * The sequence library. Every launch on the Campaigns page comes from this
 * list, so adding a new sequence means adding one entry here: no new screen,
 * route or style.
 *
 * Each touchpoint names the lowest intensity it belongs to. "Light" sends the
 * level 1 touchpoints, "Balanced" adds level 2 and "Aggressive" sends all
 * three levels. Day 0 is the anchor date the owner picks (launch day, sale
 * start, restock day …); other days are counted from it.
 *
 * A sequence can have its own version for a kind of store (`variants`): a
 * streetwear drop is a countdown and a sell-out, not a "how to use it"
 * email and a launch discount. Stores of other kinds get the default list.
 * `match` names the labels of library emails that suit the sequence, so
 * the owner only sees Black Friday emails for Black Friday.
 */

export const intensities = [
  {
    id: 'light',
    name: 'Light',
    note: 'The essentials. For a small list or a soft launch.'
  },
  {
    id: 'balanced',
    name: 'Balanced',
    note: 'Email and SMS at the moments that sell.'
  },
  {
    id: 'aggressive',
    name: 'Aggressive',
    note: 'Every touchpoint. For a big moment with real demand.'
  }
] as const
export type Intensity = (typeof intensities)[number]['id']
const levelOf: Record<Intensity, 1 | 2 | 3> = {
  light: 1,
  balanced: 2,
  aggressive: 3
}

export const playbookCategories = [
  { id: 'launch', name: 'Launches' },
  { id: 'stock', name: 'Stock' },
  { id: 'offer', name: 'Sales and offers' },
  { id: 'moment', name: 'Holidays' },
  { id: 'brand', name: 'Brand and content' },
  { id: 'loyalty', name: 'Loyalty and win-back' }
] as const
export type PlaybookCategory = (typeof playbookCategories)[number]['id']

export type Touchpoint = {
  day: number
  channel: CampaignFormat
  level: 1 | 2 | 3
  title: string
  goal: string
  /** The kind of library email that suits it, when not the sequence's own. */
  type?: EmailType
}

/** Kinds of store whose sequences can differ. */
export const brandStyles = [
  { id: 'streetwear', name: 'Streetwear and hype drops' },
  { id: 'fashion', name: 'Fashion and accessories' },
  { id: 'beauty', name: 'Beauty and skincare' },
  { id: 'wellness', name: 'Health and wellness' },
  { id: 'food', name: 'Food and drink' },
  { id: 'general', name: 'Other stores' }
] as const
export type BrandStyle = (typeof brandStyles)[number]['id']

const styleOfIndustry: Partial<Record<Industry, BrandStyle>> = {
  apparel: 'fashion',
  accessories: 'fashion',
  jewelry: 'fashion',
  skincare: 'beauty',
  beauty: 'beauty',
  beauty_tools: 'beauty',
  haircare: 'beauty',
  supplements: 'wellness',
  wellness: 'wellness',
  fitness: 'wellness',
  food_drink: 'food',
  kitchen: 'food'
}
const streetwearWords =
  /\b(streetwear|street wear|hypebeast|skatewear|skate brand|hype drops?)\b/i

/** The store's kind from its industry and its own words about what it sells. */
export function brandStyleOf(
  industry: Industry | null | undefined,
  words: string | null | undefined
): BrandStyle {
  const style = industry ? (styleOfIndustry[industry] ?? 'general') : 'general'
  if (
    (style === 'fashion' || style === 'general') &&
    streetwearWords.test(words ?? '')
  )
    return 'streetwear'
  return style
}
export type Playbook = {
  id: string
  name: string
  category: PlaybookCategory
  summary: string
  /** Name of the day-0 date the owner picks. */
  anchor: string
  popular?: boolean
  keywords?: string[]
  /** Labels of library emails that suit it. */
  match: { types: EmailType[]; seasons?: Season[]; offers?: OfferType[] }
  touchpoints: Touchpoint[]
}

const D = 'email_design' as const
const T = 'email_text' as const
const S = 'sms' as const
const t = (
  day: number,
  channel: CampaignFormat,
  level: 1 | 2 | 3,
  title: string,
  goal: string,
  type?: EmailType
): Touchpoint =>
  type
    ? { day, channel, level, title, goal, type }
    : { day, channel, level, title, goal }

export const playbooks: Playbook[] = [
  // Launches
  {
    id: 'product-drop',
    name: 'Product drop',
    category: 'launch',
    summary: 'Something new. Build hype, reveal it, then push.',
    anchor: 'Drop day',
    popular: true,
    keywords: ['new product', 'launch', 'release'],
    match: { types: ['launch', 'new_arrivals'] },
    touchpoints: [
      t(
        -7,
        D,
        3,
        'First tease',
        'Hint that something new is coming without showing it.'
      ),
      t(
        -5,
        T,
        2,
        'Behind the product',
        'Short founder note on why it was made.'
      ),
      t(-3, D, 1, 'Build anticipation', 'Show a glimpse and the launch date.'),
      t(
        -2,
        S,
        2,
        'Join the early list',
        'Invite text subscribers to get first access.'
      ),
      t(-1, S, 3, 'Tomorrow', 'Remind people of the exact launch time.'),
      t(0, D, 1, 'The reveal', 'Full reveal with a direct link to buy.'),
      t(
        0,
        S,
        1,
        'It’s live',
        'Short text with the link the moment it goes live.'
      ),
      t(
        0,
        T,
        3,
        'Resend to non-openers',
        'Plain resend of the reveal to people who did not open it.'
      ),
      t(1, D, 3, 'First reviews', 'Early reactions from the first buyers.'),
      t(
        2,
        S,
        2,
        'Selling fast',
        'Real stock or demand update for clickers who did not buy.'
      ),
      t(
        3,
        D,
        3,
        'Last chance email',
        'Last call on launch pricing or the first batch.'
      ),
      t(3, S, 1, 'Last chance', 'Short final reminder for engaged non-buyers.')
    ]
  },
  {
    id: 'collection-launch',
    name: 'Collection launch',
    category: 'launch',
    summary: 'Several products at once. Tell the story behind them.',
    anchor: 'Launch day',
    popular: true,
    keywords: ['collection', 'range', 'line', 'season'],
    match: { types: ['collection', 'launch', 'new_arrivals'] },
    touchpoints: [
      t(-7, T, 3, 'A first hint', 'Plain note that a new collection is close.'),
      t(
        -5,
        D,
        1,
        'Tell the story',
        'The idea or problem behind the collection.'
      ),
      t(
        -2,
        S,
        2,
        'Early access list',
        'Invite text subscribers to get in first.'
      ),
      t(-1, D, 3, 'First look', 'Show two or three pieces before launch.'),
      t(
        0,
        D,
        1,
        'Meet the collection',
        'Every piece in one email, each with its link.'
      ),
      t(0, S, 2, 'Live now', 'Short launch text with the collection link.'),
      t(2, D, 2, 'How to use it', 'Show pieces in use or paired together.'),
      t(
        4,
        T,
        1,
        'Find your favourite',
        'Help readers choose one piece for what they need.'
      ),
      t(5, S, 3, 'Most loved so far', 'The early best sellers.'),
      t(
        6,
        D,
        3,
        'Last call on the launch offer',
        'Closing reminder if a launch offer runs.'
      )
    ]
  },
  {
    id: 'preorder',
    name: 'Pre-order',
    category: 'launch',
    summary: 'Take orders before stock lands. Sell the first batch early.',
    anchor: 'Pre-order opens',
    popular: true,
    keywords: ['preorder', 'pre-sale', 'presale', 'waitlist'],
    match: { types: ['launch', 'announcement'] },
    touchpoints: [
      t(
        -3,
        D,
        2,
        'Coming soon',
        'Announce the product and when pre-orders open.'
      ),
      t(-1, S, 3, 'Tomorrow', 'Reminder that pre-orders open tomorrow.'),
      t(
        0,
        D,
        1,
        'Pre-orders are open',
        'Open pre-orders with the ship date and any early price.'
      ),
      t(0, S, 1, 'Pre-order now', 'Short text with the pre-order link.'),
      t(
        2,
        T,
        2,
        'Why pre-order',
        'The benefit: early price, first batch or guaranteed stock.'
      ),
      t(
        5,
        D,
        3,
        'How it is going',
        'Progress on the first batch or how many are reserved.'
      ),
      t(
        7,
        D,
        1,
        'Last chance to pre-order',
        'Final days before pre-order pricing ends.'
      ),
      t(7, S, 2, 'Pre-orders close soon', 'Short closing reminder.')
    ]
  },
  {
    id: 'limited-edition',
    name: 'Limited edition',
    category: 'launch',
    summary: 'A small run that will not come back. Scarcity does the work.',
    anchor: 'Release day',
    keywords: ['limited', 'small batch', 'exclusive'],
    match: { types: ['launch', 'new_arrivals'] },
    touchpoints: [
      t(
        -4,
        D,
        2,
        'Something limited',
        'Tease a limited run and the release date.'
      ),
      t(
        -2,
        T,
        3,
        'How few we made',
        'Honest note on quantity and why it is limited.'
      ),
      t(-1, S, 1, 'Tomorrow', 'Release time reminder.'),
      t(0, D, 1, 'Now available', 'Release email with a buy link.'),
      t(0, S, 1, 'Live now', 'Short text the moment it is live.'),
      t(
        1,
        S,
        2,
        'Going fast',
        'Real stock update for clickers who did not buy.'
      ),
      t(
        2,
        D,
        3,
        'Almost gone',
        'What is left, with sizes or variants still in stock.'
      ),
      t(3, S, 3, 'Final units', 'Last text before it sells out.')
    ]
  },
  {
    id: 'collab-launch',
    name: 'Collaboration launch',
    category: 'launch',
    summary: 'A product made with another brand or creator.',
    anchor: 'Launch day',
    keywords: ['collab', 'partner', 'creator', 'influencer'],
    match: { types: ['launch', 'collection'] },
    touchpoints: [
      t(
        -5,
        D,
        2,
        'Meet the partner',
        'Who the partner is and why you teamed up.'
      ),
      t(
        -2,
        T,
        3,
        'How it came together',
        'Behind-the-scenes story of the collaboration.'
      ),
      t(-1, S, 3, 'Tomorrow', 'Launch time reminder.'),
      t(
        0,
        D,
        1,
        'The collaboration is here',
        'Launch email with the products and links.'
      ),
      t(0, S, 1, 'Live now', 'Short launch text.'),
      t(2, D, 2, 'In use', 'The products in real use or styled.'),
      t(4, T, 1, 'Last chance', 'Closing reminder before it ends or sells out.')
    ]
  },
  {
    id: 'new-variant',
    name: 'New flavour, scent or colour',
    category: 'launch',
    summary: 'A new version of something people already buy.',
    anchor: 'Launch day',
    keywords: [
      'variant',
      'flavor',
      'flavour',
      'scent',
      'colour',
      'color',
      'shade'
    ],
    match: { types: ['new_arrivals', 'launch'] },
    touchpoints: [
      t(
        -2,
        T,
        2,
        'Guess what is new',
        'Short teaser to past buyers of the original.'
      ),
      t(
        0,
        D,
        1,
        'Say hello to the new one',
        'Introduce the new version next to the original.'
      ),
      t(0, S, 2, 'Out now', 'Short launch text.'),
      t(2, D, 3, 'Pair it with', 'Show it with the products it goes with.'),
      t(3, T, 1, 'Which one is yours?', 'Help people choose between versions.')
    ]
  },
  {
    id: 'bundle-launch',
    name: 'New bundle or set',
    category: 'launch',
    summary: 'Products sold together for a better price.',
    anchor: 'Launch day',
    keywords: ['bundle', 'set', 'kit', 'routine'],
    match: { types: ['bundle', 'launch'], offers: ['bundle_price'] },
    touchpoints: [
      t(
        -2,
        T,
        3,
        'For the full routine',
        'Tease a set for people who buy several products.'
      ),
      t(0, D, 1, 'The new set', 'What is inside and what it saves.'),
      t(0, S, 2, 'The set is live', 'Short launch text.'),
      t(
        2,
        T,
        1,
        'Why the set saves you',
        'Simple price comparison against buying alone.'
      ),
      t(4, S, 3, 'Last call', 'Closing reminder if the set price is limited.')
    ]
  },

  // Stock
  {
    id: 'restock',
    name: 'Restock',
    category: 'stock',
    summary: 'It sold out and it is back. Waitlist first.',
    anchor: 'Restock day',
    popular: true,
    keywords: ['back in stock', 'waitlist', 'sold out'],
    match: { types: ['restock'] },
    touchpoints: [
      t(-5, D, 3, 'Coming back', 'Announce the restock date.'),
      t(-3, T, 3, 'Why it sold out', 'Honest note on demand and what changed.'),
      t(-2, T, 1, 'Heads up', 'Tell the waitlist it is coming back and when.'),
      t(
        -1,
        S,
        2,
        'Waitlist first',
        'Early link for the waitlist before the public.'
      ),
      t(
        0,
        D,
        1,
        'Back in stock',
        'Restock email for everyone with a buy link.'
      ),
      t(0, S, 1, 'Back now', 'Short text the moment it is back.'),
      t(1, D, 3, 'What people say', 'Reviews of the product.'),
      t(
        2,
        T,
        2,
        'Selling fast',
        'Real stock update. Only send if it is moving.'
      ),
      t(3, S, 3, 'Last of this batch', 'Final text when stock is low.')
    ]
  },
  {
    id: 'low-stock',
    name: 'Almost sold out',
    category: 'stock',
    summary: 'Real low stock on a popular product. Short and urgent.',
    anchor: 'Send day',
    keywords: ['low stock', 'scarcity', 'running out'],
    match: { types: ['restock', 'bestsellers'] },
    touchpoints: [
      t(0, D, 1, 'Almost gone', 'What is left, with a buy link.'),
      t(0, S, 2, 'Low stock', 'Short text to engaged subscribers.'),
      t(
        1,
        T,
        3,
        'Why people love it',
        'Reviews and reasons to buy before it is gone.'
      ),
      t(2, S, 1, 'Final units', 'Last reminder before it sells out.')
    ]
  },
  {
    id: 'price-drop',
    name: 'Price drop',
    category: 'stock',
    summary: 'A product got cheaper. Tell the people who looked at it.',
    anchor: 'Price drop day',
    keywords: ['price', 'cheaper', 'lower price'],
    match: { types: ['sale', 'bestsellers'] },
    touchpoints: [
      t(0, D, 1, 'New lower price', 'The product and its new price.'),
      t(0, S, 2, 'Price dropped', 'Short text with the link.'),
      t(
        2,
        T,
        3,
        'Still thinking about it?',
        'For people who viewed it before.'
      ),
      t(
        3,
        T,
        1,
        'Still at the lower price',
        'Reminder for people who clicked and did not buy.'
      )
    ]
  },
  {
    id: 'discontinued',
    name: 'Final stock, being retired',
    category: 'stock',
    summary: 'A product is leaving for good. Let fans stock up.',
    anchor: 'Announcement day',
    keywords: ['discontinued', 'retired', 'last chance', 'final'],
    match: { types: ['announcement', 'sale'] },
    touchpoints: [
      t(
        0,
        D,
        1,
        'We are retiring this',
        'Why it is leaving and how long it is available.'
      ),
      t(0, S, 2, 'Leaving soon', 'Short text to past buyers.'),
      t(3, T, 2, 'Stock up', 'Note for regular buyers to get enough.'),
      t(5, S, 1, 'Last units', 'Final text before it is gone.'),
      t(6, D, 3, 'Gone after today', 'Final email on the last day.')
    ]
  },

  // Sales and offers
  {
    id: 'sale-event',
    name: 'Sale or event',
    category: 'offer',
    summary: 'A discount or a date. Early access, then urgency.',
    anchor: 'Sale starts',
    popular: true,
    keywords: ['sale', 'discount', 'promotion', 'event'],
    match: { types: ['sale'] },
    touchpoints: [
      t(-3, D, 3, 'Save the date', 'The sale dates and what will be included.'),
      t(-2, T, 2, 'It’s coming', 'Plain reminder that the sale starts soon.'),
      t(-1, D, 1, 'Early access', 'Best customers get the sale a day early.'),
      t(
        -1,
        S,
        2,
        'Early access text',
        'Early link for engaged text subscribers.'
      ),
      t(
        0,
        D,
        1,
        'Doors open',
        'The sale is live for everyone. Lead with the offer.'
      ),
      t(0, S, 2, 'We’re live', 'Short text when the sale opens.'),
      t(1, D, 2, 'Best sellers', 'Most popular items in the sale.'),
      t(1, T, 3, 'Still on', 'Plain reminder for people who have not opened.'),
      t(2, D, 3, 'Final day', 'Last day of the sale.'),
      t(2, S, 1, 'Final reminder', 'Hours left. One short text.')
    ]
  },
  {
    id: 'flash-sale',
    name: 'Flash sale',
    category: 'offer',
    summary: '24 to 48 hours only. Fast and loud.',
    anchor: 'Sale starts',
    popular: true,
    keywords: ['flash', '24 hours', '48 hours', 'one day'],
    match: { types: ['sale'] },
    touchpoints: [
      t(-1, S, 3, 'Tomorrow only', 'Heads up for engaged text subscribers.'),
      t(0, D, 1, 'Flash sale', 'The offer, the end time and the link.'),
      t(0, S, 1, 'Live now', 'Short text when it opens.'),
      t(
        0,
        T,
        2,
        'Resend to non-openers',
        'Plain resend for people who did not open.'
      ),
      t(1, S, 2, 'Hours left', 'Short reminder on the last day.'),
      t(1, D, 3, 'Ending tonight', 'Final email before it closes.')
    ]
  },
  {
    id: 'buy-more-save-more',
    name: 'Buy more, save more',
    category: 'offer',
    summary: 'Bigger orders get bigger savings.',
    anchor: 'Offer starts',
    keywords: ['bogo', 'tiered', 'bundle discount', 'buy one get one'],
    match: {
      types: ['sale', 'bundle'],
      offers: ['tiered', 'bogo', 'bundle_price']
    },
    touchpoints: [
      t(-1, T, 3, 'Tomorrow', 'Short heads up about the offer.'),
      t(0, D, 1, 'Buy more, save more', 'The savings tiers, shown simply.'),
      t(0, S, 2, 'Offer is live', 'Short text with the link.'),
      t(
        1,
        T,
        2,
        'Build your order',
        'Example combinations that reach each tier.'
      ),
      t(
        2,
        D,
        3,
        'Most popular combinations',
        'What other customers put together.'
      ),
      t(3, S, 1, 'Last day', 'Final reminder.')
    ]
  },
  {
    id: 'free-shipping',
    name: 'Free shipping event',
    category: 'offer',
    summary: 'Free shipping for a short time. No discount needed.',
    anchor: 'Event starts',
    keywords: ['shipping', 'delivery', 'free shipping day'],
    match: { types: ['sale'], offers: ['free_shipping'] },
    touchpoints: [
      t(
        -1,
        T,
        3,
        'Free shipping tomorrow',
        'Heads up for engaged subscribers.'
      ),
      t(
        0,
        D,
        1,
        'Free shipping today',
        'The offer, the end time and best sellers.'
      ),
      t(0, S, 1, 'Free shipping is on', 'Short text with the link.'),
      t(1, S, 2, 'Ends tonight', 'Final reminder.')
    ]
  },
  {
    id: 'gift-with-purchase',
    name: 'Gift with purchase',
    category: 'offer',
    summary: 'A free gift instead of a discount. Protects your margin.',
    anchor: 'Offer starts',
    keywords: ['gwp', 'free gift', 'freebie'],
    match: { types: ['sale'], offers: ['gift_with_purchase'] },
    touchpoints: [
      t(
        -2,
        T,
        3,
        'Something free is coming',
        'Tease the gift without giving away the date.'
      ),
      t(
        0,
        D,
        1,
        'A free gift with your order',
        'What the gift is and how to get it.'
      ),
      t(0, S, 2, 'Gift is live', 'Short text with the link.'),
      t(
        2,
        D,
        2,
        'Gifts are running out',
        'Real update on how many gifts are left.'
      ),
      t(3, S, 1, 'Last day for the gift', 'Final reminder.')
    ]
  },
  {
    id: 'mystery-sale',
    name: 'Mystery discount',
    category: 'offer',
    summary: 'People click to reveal their own discount.',
    anchor: 'Sale starts',
    keywords: ['mystery', 'reveal', 'scratch'],
    match: { types: ['sale'] },
    touchpoints: [
      t(-1, S, 3, 'Something tomorrow', 'Short teaser.'),
      t(
        0,
        D,
        1,
        'Reveal your discount',
        'Click to reveal. Explain the range of savings.'
      ),
      t(0, S, 1, 'Reveal yours', 'Short text with the link.'),
      t(
        1,
        T,
        2,
        'Did you reveal yours?',
        'Reminder for people who did not click.'
      ),
      t(2, S, 2, 'Last day', 'Final reminder.')
    ]
  },
  {
    id: 'vip-early-access',
    name: 'VIP early access',
    category: 'offer',
    summary: 'Best customers shop first. Everyone else waits.',
    anchor: 'VIP access opens',
    keywords: ['vip', 'loyal', 'best customers', 'early access'],
    match: {
      types: ['sale', 'announcement'],
      offers: ['early_access', 'loyalty']
    },
    touchpoints: [
      t(
        -2,
        T,
        2,
        'You are on the list',
        'Tell VIPs they get in first and when.'
      ),
      t(
        0,
        D,
        1,
        'Your early access is open',
        'The VIP link and what is included.'
      ),
      t(0, S, 1, 'You’re in', 'Short text for VIPs with the link.'),
      t(1, T, 3, 'VIP picks', 'What other VIPs are buying.'),
      t(
        2,
        S,
        2,
        'Opens to everyone tomorrow',
        'Last chance before the public gets in.'
      )
    ]
  },
  {
    id: 'clearance',
    name: 'Clearance',
    category: 'offer',
    summary: 'Clear old stock. Deeper cuts as the days go on.',
    anchor: 'Clearance starts',
    keywords: ['clearance', 'warehouse', 'end of season', 'markdown'],
    match: { types: ['sale'] },
    touchpoints: [
      t(
        0,
        D,
        1,
        'Clearance is open',
        'What is on clearance and how much it saves.'
      ),
      t(0, S, 2, 'Clearance is live', 'Short text with the link.'),
      t(2, D, 2, 'New markdowns', 'Items that just got cheaper.'),
      t(4, T, 3, 'Final cuts', 'Last and biggest markdowns.'),
      t(5, S, 1, 'Last day', 'Final reminder.')
    ]
  },

  // Holidays
  {
    id: 'bfcm',
    name: 'Black Friday and Cyber Monday',
    category: 'moment',
    summary:
      'The biggest weekend of the year, from early access to last hours.',
    anchor: 'Black Friday',
    popular: true,
    keywords: ['black friday', 'cyber monday', 'bfcm', 'november'],
    match: {
      types: ['sale', 'holiday'],
      seasons: ['black_friday', 'cyber_monday']
    },
    touchpoints: [
      t(
        -7,
        T,
        3,
        'Make your list',
        'Tell people what will be on sale so they plan.'
      ),
      t(
        -4,
        D,
        2,
        'Get early access',
        'Invite people to sign up for early access.'
      ),
      t(-1, D, 1, 'Early access', 'Early link for subscribers.'),
      t(-1, S, 2, 'Early access text', 'Early link for text subscribers.'),
      t(0, D, 1, 'Black Friday is live', 'The offer for everyone.'),
      t(0, S, 1, 'It’s live', 'Short text when the sale opens.'),
      t(
        1,
        T,
        3,
        'Still going',
        'Plain reminder for people who have not opened.'
      ),
      t(2, D, 2, 'Weekend picks', 'Best sellers in the sale.'),
      t(3, D, 1, 'Cyber Monday', 'Cyber Monday offer or extension.'),
      t(3, S, 2, 'Cyber Monday text', 'Short text with the link.'),
      t(4, S, 3, 'Final hours', 'Last text before the offer ends.')
    ]
  },
  {
    id: 'holiday-gifting',
    name: 'Holiday gift season',
    category: 'moment',
    summary: 'Gift guides up to the last shipping day, then gift cards.',
    anchor: 'Last shipping day',
    keywords: [
      'christmas',
      'gifts',
      'december',
      'gift guide',
      'shipping cutoff'
    ],
    match: { types: ['gift_guide', 'holiday'], seasons: ['holiday', 'winter'] },
    touchpoints: [
      t(-14, D, 1, 'Gift guide', 'Gifts grouped by person or price.'),
      t(
        -10,
        T,
        3,
        'Gifts by person',
        'Plain list of ideas for each kind of person.'
      ),
      t(-7, D, 2, 'Top gifts', 'The most gifted products.'),
      t(-3, S, 2, 'Order soon', 'Reminder of the shipping cutoff.'),
      t(
        -1,
        D,
        2,
        'Shipping cutoff tomorrow',
        'Last full email before the cutoff.'
      ),
      t(0, S, 1, 'Last day to ship', 'Final text before the cutoff.'),
      t(1, D, 1, 'Gift cards', 'Gift cards for anyone who missed the cutoff.'),
      t(2, S, 3, 'Still need a gift?', 'Short gift card text.')
    ]
  },
  {
    id: 'valentines',
    name: 'Valentine’s Day',
    category: 'moment',
    summary: 'Gifts for them, and a treat for yourself.',
    anchor: 'Valentine’s Day',
    keywords: ['valentine', 'february', 'love', 'gift'],
    match: { types: ['gift_guide', 'holiday'], seasons: ['valentines'] },
    touchpoints: [
      t(-10, D, 1, 'Gifts for them', 'Gift ideas with prices.'),
      t(-6, T, 3, 'Treat yourself', 'For people buying for themselves.'),
      t(-4, S, 2, 'Order by', 'Shipping cutoff reminder.'),
      t(-3, D, 1, 'Last shipping day', 'Final gift email before the cutoff.'),
      t(-1, S, 3, 'Gift cards', 'Gift cards for late shoppers.'),
      t(0, T, 2, 'Happy Valentine’s Day', 'Short warm note from the brand.')
    ]
  },
  {
    id: 'mothers-day',
    name: 'Mother’s Day',
    category: 'moment',
    summary: 'Gifts for mum, timed to the shipping cutoff.',
    anchor: 'Mother’s Day',
    keywords: ['mother', 'mom', 'mum', 'may'],
    match: { types: ['gift_guide', 'holiday'], seasons: ['mothers_day'] },
    touchpoints: [
      t(-12, D, 1, 'Gifts for mum', 'Gift ideas with prices.'),
      t(-7, T, 3, 'What mums told us', 'Real reviews from mothers.'),
      t(-5, S, 2, 'Order by', 'Shipping cutoff reminder.'),
      t(-4, D, 1, 'Last shipping day', 'Final gift email before the cutoff.'),
      t(-1, S, 3, 'Gift cards', 'Gift cards for late shoppers.'),
      t(0, T, 2, 'Happy Mother’s Day', 'Short warm note from the brand.')
    ]
  },
  {
    id: 'fathers-day',
    name: 'Father’s Day',
    category: 'moment',
    summary: 'Gifts for dad, timed to the shipping cutoff.',
    anchor: 'Father’s Day',
    keywords: ['father', 'dad', 'june'],
    match: { types: ['gift_guide', 'holiday'], seasons: ['fathers_day'] },
    touchpoints: [
      t(-12, D, 1, 'Gifts for dad', 'Gift ideas with prices.'),
      t(-7, T, 3, 'Easy gifts', 'Simple picks for people who left it late.'),
      t(-5, S, 2, 'Order by', 'Shipping cutoff reminder.'),
      t(-4, D, 1, 'Last shipping day', 'Final gift email before the cutoff.'),
      t(-1, S, 3, 'Gift cards', 'Gift cards for late shoppers.'),
      t(0, T, 2, 'Happy Father’s Day', 'Short warm note from the brand.')
    ]
  },
  {
    id: 'new-year',
    name: 'New year',
    category: 'moment',
    summary: 'Fresh start. Goals, routines and a reason to restart.',
    anchor: 'New Year’s Day',
    keywords: ['january', 'new year', 'resolution', 'goals'],
    match: { types: ['holiday', 'education'], seasons: ['new_year'] },
    touchpoints: [
      t(-2, T, 3, 'Before the year ends', 'Short thank-you note for the year.'),
      t(
        0,
        D,
        1,
        'New year, fresh start',
        'Products that fit new routines or goals.'
      ),
      t(0, S, 2, 'Happy new year', 'Short text with any new-year offer.'),
      t(
        3,
        D,
        2,
        'Your new routine',
        'How to use the products in a daily routine.'
      ),
      t(7, T, 1, 'How is it going?', 'Check-in note with a helpful tip.')
    ]
  },
  {
    id: 'brand-birthday',
    name: 'Brand birthday',
    category: 'moment',
    summary: 'Celebrate the brand’s anniversary with your customers.',
    anchor: 'Birthday',
    keywords: ['anniversary', 'birthday', 'celebration'],
    match: { types: ['announcement', 'sale'] },
    touchpoints: [
      t(-2, T, 2, 'It’s almost our birthday', 'Short teaser.'),
      t(0, D, 1, 'Celebrate with us', 'The birthday offer or gift.'),
      t(0, S, 1, 'It’s our birthday', 'Short text with the link.'),
      t(1, T, 3, 'Our story so far', 'Founder note on the years so far.'),
      t(2, S, 2, 'Last day of the birthday offer', 'Final reminder.')
    ]
  },

  // Brand and content
  {
    id: 'founder-story',
    name: 'Founder story series',
    category: 'brand',
    summary: 'A short series that builds trust. No discount.',
    anchor: 'First email',
    keywords: ['founder', 'story', 'about us', 'trust'],
    match: { types: ['story'] },
    touchpoints: [
      t(
        0,
        T,
        1,
        'Why I started',
        'Personal founder note on why the brand exists.'
      ),
      t(3, D, 1, 'How it is made', 'How the product is made and sourced.'),
      t(6, T, 2, 'What we got wrong', 'An honest lesson and what changed.'),
      t(
        9,
        D,
        3,
        'What is next',
        'What is coming and an invitation to follow along.'
      )
    ]
  },
  {
    id: 'how-to-series',
    name: 'How-to series',
    category: 'brand',
    summary: 'Teach people to get more from what they bought.',
    anchor: 'First email',
    keywords: ['education', 'tips', 'how to', 'guide', 'tutorial'],
    match: { types: ['education'] },
    touchpoints: [
      t(0, D, 1, 'Getting started', 'The basics of using the product well.'),
      t(3, T, 1, 'Common mistakes', 'What people get wrong and how to fix it.'),
      t(6, D, 2, 'Pro tips', 'Tips from experienced customers or the team.'),
      t(
        9,
        T,
        3,
        'Your questions answered',
        'Answers to common customer questions.'
      ),
      t(10, S, 3, 'Running low?', 'Short reorder reminder.')
    ]
  },
  {
    id: 'customer-stories',
    name: 'Reviews and customer stories',
    category: 'brand',
    summary: 'Let customers sell for you.',
    anchor: 'First email',
    keywords: ['reviews', 'ugc', 'testimonials', 'social proof'],
    match: { types: ['social_proof'] },
    touchpoints: [
      t(0, D, 1, 'In their words', 'The best real reviews.'),
      t(
        4,
        T,
        2,
        'One customer, one story',
        'One customer’s story told in detail.'
      ),
      t(7, D, 1, 'Before and after', 'Real results from customers.'),
      t(8, S, 3, 'Most reviewed', 'Short text with the most-reviewed product.')
    ]
  },
  {
    id: 'giveaway',
    name: 'Giveaway',
    category: 'brand',
    summary: 'Grow the list and get people talking.',
    anchor: 'Giveaway opens',
    keywords: ['contest', 'giveaway', 'competition', 'win'],
    match: { types: ['announcement'] },
    touchpoints: [
      t(-1, S, 3, 'Something tomorrow', 'Short teaser.'),
      t(0, D, 1, 'Giveaway is open', 'The prize and how to enter.'),
      t(0, S, 2, 'Enter now', 'Short text with the link.'),
      t(
        3,
        T,
        2,
        'More ways to enter',
        'Extra entries for sharing or referring.'
      ),
      t(5, D, 1, 'Last day to enter', 'Final reminder.'),
      t(6, T, 3, 'And the winner is', 'Announce the winner and thank everyone.')
    ]
  },
  {
    id: 'give-back',
    name: 'Give-back week',
    category: 'brand',
    summary: 'Every order supports a cause. No discount needed.',
    anchor: 'Week starts',
    keywords: ['charity', 'donation', 'cause', 'giving tuesday'],
    match: { types: ['announcement', 'story'] },
    touchpoints: [
      t(
        0,
        D,
        1,
        'This week, every order gives back',
        'The cause and how much each order gives.'
      ),
      t(2, T, 2, 'Where the money goes', 'Plain note about the cause.'),
      t(4, D, 3, 'What we have raised so far', 'Real progress update.'),
      t(6, S, 1, 'Final day', 'Last day to take part.'),
      t(7, T, 3, 'Thank you', 'Final total and thanks.')
    ]
  },

  // Loyalty and win-back
  {
    id: 'win-back',
    name: 'We miss you',
    category: 'loyalty',
    summary: 'Bring back customers who stopped buying.',
    anchor: 'First email',
    popular: true,
    keywords: ['winback', 'win-back', 'lapsed', 'inactive', 'reactivation'],
    match: { types: ['bestsellers', 'new_arrivals', 'sale'] },
    touchpoints: [
      t(0, T, 1, 'It has been a while', 'Short personal note. No hard sell.'),
      t(3, D, 1, 'Here is what is new', 'New products since their last order.'),
      t(
        6,
        S,
        2,
        'A reason to come back',
        'Short text with an offer within your limits.'
      ),
      t(
        9,
        D,
        3,
        'Last chance on your offer',
        'Final reminder before the offer ends.'
      ),
      t(10, S, 3, 'Ends tonight', 'Last text.')
    ]
  },
  {
    id: 'vip-thanks',
    name: 'Thank your best customers',
    category: 'loyalty',
    summary: 'A thank-you and a gift for the people who buy most.',
    anchor: 'First email',
    keywords: ['vip', 'thank you', 'loyalty', 'best customers'],
    match: { types: ['announcement', 'sale'], offers: ['loyalty'] },
    touchpoints: [
      t(0, T, 1, 'Thank you', 'Personal thank-you note.'),
      t(0, S, 3, 'A thank-you text', 'Short text version of the note.'),
      t(2, D, 1, 'A gift for you', 'The gift or private offer.'),
      t(5, S, 2, 'Your gift ends soon', 'Final reminder.')
    ]
  },
  {
    id: 'referral',
    name: 'Refer a friend',
    category: 'loyalty',
    summary: 'Push your referral offer to happy customers.',
    anchor: 'First email',
    keywords: ['referral', 'refer', 'friends', 'share'],
    match: { types: ['announcement'] },
    touchpoints: [
      t(0, D, 1, 'Share and you both save', 'How the referral works.'),
      t(3, T, 1, 'Your link', 'Plain email with their personal link.'),
      t(5, S, 2, 'Share your link', 'Short text reminder.'),
      t(
        7,
        D,
        3,
        'Thank you for sharing',
        'Thank people who referred and remind the rest.'
      )
    ]
  }
]

/**
 * Versions of a sequence for one kind of store. Streetwear sells on hype and
 * scarcity: exact drop times, lookbooks, sell-outs and fit pictures, and
 * rarely a discount on the current season. Fashion sells on styling and fit.
 */
const variants: Record<string, Partial<Record<BrandStyle, Touchpoint[]>>> = {
  'product-drop': {
    streetwear: [
      t(
        -5,
        D,
        2,
        'Coming soon',
        'One image and the drop date. No price, no details yet.'
      ),
      t(
        -3,
        S,
        2,
        'Get on the drop list',
        'Text subscribers reply or click to get the link first.'
      ),
      t(
        -2,
        D,
        3,
        'Detail shots',
        'Close-ups of fabric, graphics and finishing.'
      ),
      t(-1, S, 1, 'Drops tomorrow', 'The exact drop time in their time zone.'),
      t(
        -1,
        T,
        3,
        'Why we made it',
        'Short note from the designer on the idea behind it.'
      ),
      t(0, S, 1, 'It’s live', 'The link the second it drops.'),
      t(
        0,
        D,
        1,
        'Shop the drop',
        'Every colourway with buy links and the sizes in stock.'
      ),
      t(
        1,
        D,
        2,
        'Sizes selling out',
        'Real stock: which sizes sold out and which are left.',
        'restock'
      ),
      t(2, S, 1, 'Last sizes', 'Final sizes left. No discount.'),
      t(
        3,
        D,
        3,
        'Fit pics',
        'How people are wearing it, from tagged posts.',
        'social_proof'
      )
    ]
  },
  'collection-launch': {
    streetwear: [
      t(
        -7,
        D,
        2,
        'Season teaser',
        'One cropped image and the drop date. No product names yet.'
      ),
      t(
        -5,
        S,
        3,
        'Join the drop list',
        'Text subscribers reply or click to get the link first.'
      ),
      t(
        -3,
        D,
        1,
        'Lookbook',
        'The full lookbook, no buy links yet. Build the want.'
      ),
      t(
        -2,
        T,
        3,
        'The story of the season',
        'Short creative-direction note from the designer.',
        'story'
      ),
      t(
        -1,
        D,
        2,
        'Full drop list',
        'Every piece, price and size range, and the exact drop time.'
      ),
      t(-1, S, 1, 'Drops tomorrow', 'The exact drop time in their time zone.'),
      t(0, S, 1, 'Drop is live', 'The link the second it goes live.'),
      t(
        0,
        D,
        1,
        'Shop the drop',
        'Every piece with buy links and sizes in stock.'
      ),
      t(0, S, 3, 'First hour', 'What sold out already and what is still in.'),
      t(
        1,
        D,
        2,
        'What’s left',
        'Real stock: sold-out pieces and remaining sizes.',
        'restock'
      ),
      t(
        3,
        D,
        3,
        'How it’s being worn',
        'Fit pictures and posts from people who bought.',
        'social_proof'
      ),
      t(4, S, 3, 'Last sizes', 'Final sizes left. No discount.')
    ],
    fashion: [
      t(
        -7,
        T,
        3,
        'Something new for the season',
        'Plain note that a new collection is close.'
      ),
      t(
        -5,
        D,
        1,
        'The inspiration',
        'The mood, colours and places behind the collection.',
        'story'
      ),
      t(
        -2,
        S,
        2,
        'Early access list',
        'Invite text subscribers to shop first.'
      ),
      t(-1, D, 3, 'First look', 'Two or three key pieces before launch.'),
      t(
        0,
        D,
        1,
        'The new collection',
        'The lookbook with a link to every piece.'
      ),
      t(0, S, 2, 'Live now', 'Short launch text with the collection link.'),
      t(
        2,
        D,
        2,
        'How to style it',
        'Full outfits built from the collection.',
        'education'
      ),
      t(
        4,
        T,
        1,
        'Fit and sizing',
        'Help people choose the right size and fit, so fewer returns.',
        'education'
      ),
      t(5, S, 3, 'Most loved so far', 'The early best sellers.'),
      t(
        6,
        D,
        3,
        'Last sizes in the favourites',
        'Sizes running low in the best sellers.',
        'bestsellers'
      )
    ]
  },
  restock: {
    streetwear: [
      t(
        -2,
        D,
        2,
        'It’s coming back',
        'The restock date and time. Waitlist gets the link first.'
      ),
      t(-1, S, 1, 'Restock tomorrow', 'Exact time. Tell them to set an alarm.'),
      t(0, S, 1, 'Restocked', 'The link the second it is back.'),
      t(0, D, 1, 'Back in stock', 'Every colourway and size that is back.'),
      t(
        1,
        S,
        2,
        'Sizes going fast',
        'Real stock update for clickers who did not buy.'
      ),
      t(
        2,
        D,
        3,
        'How people wear it',
        'Fit pictures from customers.',
        'social_proof'
      ),
      t(3, S, 3, 'Last sizes', 'Final sizes left in this restock.')
    ]
  },
  'limited-edition': {
    streetwear: [
      t(
        -4,
        D,
        1,
        'Raffle is open',
        'Enter for the chance to buy. Say when the raffle closes.',
        'announcement'
      ),
      t(-3, S, 2, 'Enter the raffle', 'Short text with the raffle link.'),
      t(-2, S, 1, 'Raffle closes tonight', 'Last call to enter.'),
      t(
        -1,
        T,
        1,
        'Winners are chosen',
        'Winners check their inbox; everyone else gets the public time for any pieces left.'
      ),
      t(
        0,
        D,
        2,
        'Leftover pieces drop',
        'Any unclaimed pieces go live for everyone.'
      ),
      t(0, S, 2, 'Live now', 'Short text the moment leftovers go live.'),
      t(
        1,
        D,
        3,
        'Sold out',
        'Thank people, show the piece and hint at what is next.'
      )
    ]
  },
  'collab-launch': {
    streetwear: [
      t(
        -5,
        D,
        1,
        'Collab announced',
        'Who you teamed up with and the drop date.'
      ),
      t(
        -3,
        D,
        3,
        'Behind the collab',
        'Process pictures and how it came together.',
        'story'
      ),
      t(
        -2,
        S,
        2,
        'Get the link first',
        'Text subscribers join the early list.'
      ),
      t(-1, S, 1, 'Drops tomorrow', 'Exact drop time.'),
      t(
        0,
        D,
        1,
        'The collab is live',
        'Every piece with buy links and sizes in stock.'
      ),
      t(0, S, 1, 'Live now', 'The link the second it drops.'),
      t(1, S, 2, 'Selling out', 'Real stock update.'),
      t(2, D, 3, 'Fit pics', 'How people are wearing it.', 'social_proof')
    ]
  },
  preorder: {
    streetwear: [
      t(
        -1,
        S,
        2,
        'Pre-order window opens tomorrow',
        'Exact time the window opens.'
      ),
      t(
        0,
        D,
        1,
        'Pre-order window is open',
        'Made to order. Say when the window closes and when it ships.'
      ),
      t(0, S, 1, 'Pre-order now', 'Short text with the link.'),
      t(
        2,
        D,
        3,
        'How it’s made',
        'Production pictures and materials.',
        'story'
      ),
      t(
        4,
        S,
        2,
        '48 hours left',
        'The window closes soon. It will not be made again.'
      ),
      t(5, D, 1, 'Window closes tonight', 'Last chance to order.'),
      t(5, S, 3, 'Last call', 'Final text before the window closes.')
    ]
  },
  'new-variant': {
    streetwear: [
      t(-1, S, 2, 'New colourway tomorrow', 'Exact drop time.'),
      t(0, D, 1, 'New colourway', 'The new colourway with sizes in stock.'),
      t(0, S, 1, 'Live now', 'The link the second it drops.'),
      t(
        2,
        D,
        3,
        'Side by side',
        'Every colourway together, so people pick theirs.'
      )
    ],
    fashion: [
      t(
        -2,
        T,
        2,
        'New colours are coming',
        'Short teaser to past buyers of the style.'
      ),
      t(0, D, 1, 'New colours', 'The new colours with a link to each.'),
      t(0, S, 2, 'Out now', 'Short launch text.'),
      t(
        2,
        D,
        3,
        'How to wear them',
        'Outfits built around the new colours.',
        'education'
      ),
      t(3, T, 1, 'Which one is yours?', 'Help people choose a colour.')
    ]
  },
  'sale-event': {
    streetwear: [
      t(
        -2,
        D,
        2,
        'Archive sale coming',
        'Past-season pieces only. The date and what is included.'
      ),
      t(-1, S, 1, 'Early access tonight', 'Early link for the list.'),
      t(
        0,
        D,
        1,
        'Archive sale is open',
        'Past-season pieces only. Current season stays full price.'
      ),
      t(0, S, 2, 'Archive sale is live', 'Short text with the link.'),
      t(1, S, 3, 'Sizes going', 'Real stock update.'),
      t(2, D, 3, 'Final day', 'Last day of the archive sale.'),
      t(2, S, 1, 'Ends tonight', 'Hours left.')
    ]
  },
  bfcm: {
    streetwear: [
      t(
        -3,
        D,
        2,
        'Black Friday drop coming',
        'An exclusive piece or capsule, not a discount. The drop time.'
      ),
      t(-1, S, 1, 'Drops Friday', 'Exact drop time.'),
      t(
        0,
        D,
        1,
        'The Black Friday drop',
        'The exclusive pieces with buy links.'
      ),
      t(0, S, 1, 'Live now', 'The link the second it drops.'),
      t(
        1,
        D,
        3,
        'Archive picks',
        'A small archive sale for past-season pieces.',
        'sale'
      ),
      t(2, S, 2, 'Last sizes', 'Real stock update.'),
      t(3, D, 1, 'Cyber Monday', 'A restock of what sold out, or a last call.'),
      t(4, S, 3, 'Final hours', 'Last text of the weekend.')
    ]
  }
}

const byId = new Map(playbooks.map((p) => [p.id, p]))
const normal = (s: string) => s.toLowerCase().replace(/[’']/g, '').trim()

export const playbookIds = playbooks.map((p) => p.id)

/** Finds a playbook by id, or by name for older links (?purpose=Restock). */
export function findPlaybook(value: string | null | undefined) {
  if (!value) return undefined
  return (
    byId.get(value) ?? playbooks.find((p) => normal(p.name) === normal(value))
  )
}

/** The sequence's touchpoints for a kind of store (its own version, if any). */
export function touchpointsOf(playbook: Playbook, style: BrandStyle) {
  return variants[playbook.id]?.[style] ?? playbook.touchpoints
}

/** Whether a kind of store gets its own version of the sequence. */
export function hasVariant(playbook: Playbook, style: BrandStyle) {
  return Boolean(variants[playbook.id]?.[style])
}

/** Every store kind that has its own version, for tests. */
export function variantStyles(playbook: Playbook) {
  return Object.keys(variants[playbook.id] ?? {}) as BrandStyle[]
}

export function touchpointsFor(
  playbook: Playbook,
  intensity: Intensity,
  style: BrandStyle = 'general'
) {
  const max = levelOf[intensity]
  return touchpointsOf(playbook, style)
    .filter((tp) => tp.level <= max)
    .sort((a, b) => a.day - b.day)
}

/** Days before the anchor date that the most intense version starts. */
export function leadDays(playbook: Playbook, style: BrandStyle = 'general') {
  return Math.max(
    0,
    -Math.min(...touchpointsOf(playbook, style).map((tp) => tp.day))
  )
}

const typeWords: [RegExp, EmailType][] = [
  [
    /review|reactions|what people say|in their words|customer|fit pics|being worn/i,
    'social_proof'
  ],
  [
    /how to|tips|routine|mistakes|questions|getting started|sizing|style it/i,
    'education'
  ],
  [
    /story|behind|why i|why we|founder|inspiration|how it came|how it.s made|how it is made/i,
    'story'
  ],
  [
    /best sellers|most popular|most loved|top gifts|most reviewed|picks/i,
    'bestsellers'
  ],
  [/gift guide|gifts for|gifts by|gift ideas/i, 'gift_guide']
]

/** The kind of library email a touchpoint should look like. */
export function emailTypeOf(tp: Touchpoint, playbook: Playbook): EmailType {
  if (tp.type) return tp.type
  const words = `${tp.title} ${tp.goal}`
  return (
    typeWords.find(([re]) => re.test(words))?.[1] ??
    playbook.match.types[0] ??
    'other'
  )
}

export function mix(touchpoints: Touchpoint[]) {
  const count = { email_design: 0, email_text: 0, sms: 0 }
  for (const tp of touchpoints) count[tp.channel]++
  return count
}

export function searchPlaybooks(
  query: string,
  category: PlaybookCategory | 'popular' | 'all'
) {
  const words = normal(query).split(/\s+/).filter(Boolean)
  return playbooks.filter((p) => {
    if (words.length) {
      const hay = normal([p.name, p.summary, ...(p.keywords ?? [])].join(' '))
      return words.every((w) => hay.includes(w))
    }
    if (category === 'all') return true
    if (category === 'popular') return Boolean(p.popular)
    return p.category === category
  })
}

export function addDays(day: string, days: number) {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export type DatedTouchpoint = Touchpoint & { date: string; past: boolean }
export function datePlan(
  touchpoints: Touchpoint[],
  anchorDate: string,
  today: string
): DatedTouchpoint[] {
  return touchpoints.map((tp) => {
    const date = addDays(anchorDate, tp.day)
    return { ...tp, date, past: date < today }
  })
}
