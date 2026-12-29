import { isNonProduct } from '@/features/onboarding/catalog/non-product'
import { z } from 'zod'
import {
  playbooks,
  searchPlaybooks,
  touchpointsFor,
  type Playbook,
  type PlaybookCategory
} from './playbooks'

/**
 * SEQ-CARDS (owner request, 28 Dec 2026): how each sequence looks on the
 * Campaigns page and in the "Pick a sequence" step. Two of its emails and one
 * of its texts are drawn on a colored card. The words and colors below are
 * the originals; a super admin changes them on Admin, Sequence cards, and
 * the database holds only what was changed. The messages themselves (days,
 * channels, counts) always come from the sequence library.
 */
export const cardThemes = ['forest', 'stone', 'lime', 'soft'] as const
export type CardTheme = (typeof cardThemes)[number]
export const cardThemeWords: Record<CardTheme, string> = {
  forest: 'Dark green',
  stone: 'Gray',
  lime: 'Lime',
  soft: 'Light lime'
}

export const mailLayouts = ['photo', 'cover', 'bold', 'grid', 'letter'] as const
export type MailLayout = (typeof mailLayouts)[number]
export const mailLayoutWords: Record<MailLayout, string> = {
  photo: 'Photo on top, words under it',
  cover: 'Words over a full photo',
  bold: 'Big words, photo under them',
  grid: 'Four photos',
  letter: 'Plain letter, no photo'
}

export const cardLimits = {
  name: 32,
  headline: 40,
  body: 160,
  button: 24,
  text: 60
} as const

const line = (max: number, thing: string) =>
  z.string().trim().max(max, `Keep the ${thing} to ${max} characters.`)
const mailSchema = z.object({
  layout: z.enum(mailLayouts, 'Choose a layout.'),
  headline: line(cardLimits.headline, 'headline').min(1, 'Write a headline.'),
  body: line(cardLimits.body, 'text under the headline'),
  button: line(cardLimits.button, 'button words'),
  /** An uploaded picture's id; null shows the store's own photos. */
  picture: z.uuid().nullable()
})
export const sequenceCardSchema = z.object({
  name: line(cardLimits.name, 'name').min(1, 'Write a name.'),
  theme: z.enum(cardThemes, 'Choose a color.'),
  front: mailSchema,
  back: mailSchema,
  /** The text message bubble; empty shows none. */
  text: line(cardLimits.text, 'text message'),
  hidden: z.boolean()
})
export type CardMail = z.infer<typeof mailSchema>
export type CardContent = z.infer<typeof sequenceCardSchema>

export type SequenceCard = CardContent & {
  id: string
  category: PlaybookCategory
  messages: number
  days: number
  /** The saved version; 0 when it was never changed. */
  revision: number
  /** A super admin's own version is shown, not the original. */
  changed: boolean
}

/** How many cards the Campaigns page shows before See all. */
export const firstCardCount = 4
export const originalFirstCards = [
  'product-drop',
  'restock',
  'sale-event',
  'win-back'
]

type MailWords = [MailLayout, string, string?, string?]
const mail = ([layout, headline, body = '', button = '']: MailWords) => ({
  layout,
  headline,
  body,
  button,
  picture: null
})
const card = (
  name: string,
  theme: CardTheme,
  front: MailWords,
  back: MailWords,
  text = ''
): CardContent => ({
  name,
  theme,
  front: mail(front),
  back: mail(back),
  text,
  hidden: false
})

/** The original cards. Every sequence in the library has one. */
export const originalCards: Record<string, CardContent> = {
  'product-drop': card(
    'Product drop',
    'forest',
    [
      'photo',
      'Meet the new one',
      'It is here, and it is yours first.',
      'Shop it now'
    ],
    ['cover', 'It lands Thursday', 'Almost here.', 'Remind me'],
    'It is live. Yours is here'
  ),
  'collection-launch': card(
    'Collection launch',
    'lime',
    ['grid', 'Meet the collection', '', 'See every piece'],
    [
      'photo',
      'The story behind it',
      'Why we made these together.',
      'Read more'
    ],
    'The new collection is live'
  ),
  preorder: card(
    'Pre-order',
    'stone',
    ['bold', 'Order yours first', 'Pre-orders are open.', 'Pre-order now'],
    ['cover', 'Coming soon', 'Pre-orders open this week.', 'Remind me'],
    'Pre-orders are open. Save yours'
  ),
  'limited-edition': card(
    'Limited edition',
    'forest',
    ['bold', 'Only a few', 'One small run. Then it is gone.', 'Get yours'],
    ['cover', 'Something limited', 'Out this week.', 'Remind me'],
    'It goes live tomorrow at 10'
  ),
  'collab-launch': card(
    'Collaboration',
    'soft',
    ['photo', 'We made this together', 'Two brands, one product.', 'See it'],
    ['cover', 'Meet our partner', 'Out this week.', 'Meet them'],
    'Our collaboration is live'
  ),
  'new-variant': card(
    'New flavor or color',
    'lime',
    [
      'photo',
      'Say hello to the new one',
      'The one you love, made new.',
      'Try it'
    ],
    [
      'letter',
      'Guess what is new',
      'Hi,\n\nYou know the original.\n\nNow it has a sibling.'
    ],
    'The new one is out now'
  ),
  'bundle-launch': card(
    'New bundle or set',
    'stone',
    ['grid', 'Better together', '', 'Shop the set'],
    [
      'letter',
      'Why the set saves you',
      'Hi,\n\nBuying them one by one costs more.\n\nHere is the simple math.'
    ],
    'The new set is live'
  ),
  restock: card(
    'Restock',
    'stone',
    ['bold', 'It is back', 'In stock again, for now.', 'Get yours'],
    [
      'letter',
      'It is back on Thursday',
      'Hi,\n\nYou asked us to tell you.\n\nYou get the link a day early.'
    ],
    'You waited, so you go first'
  ),
  'low-stock': card(
    'Almost sold out',
    'lime',
    ['bold', 'Almost gone', 'The last ones are here.', 'Get yours'],
    ['photo', 'Still want one?', 'A few are left.', 'See what is left'],
    'Only a few left in stock'
  ),
  'price-drop': card(
    'Price drop',
    'soft',
    ['photo', 'New lower price', 'Same product. Costs less.', 'See the price'],
    [
      'letter',
      'Still at the lower price',
      'Hi,\n\nYou looked at this one.\n\nIt costs less now.'
    ],
    'The price just dropped'
  ),
  discontinued: card(
    'Final stock',
    'forest',
    [
      'cover',
      'One last time',
      'We are retiring this one.',
      'Get the last ones'
    ],
    [
      'letter',
      'Stock up while you can',
      'Hi,\n\nThis one is leaving for good.\n\nWe wanted you to know first.'
    ],
    'Last units. Then it is gone'
  ),
  'sale-event': card(
    'Sale',
    'lime',
    ['bold', 'The sale is on', 'Starts now, for everyone.', 'Shop the sale'],
    ['grid', 'What everyone is buying', '', 'Shop the sale'],
    'A few hours left on the sale'
  ),
  'flash-sale': card(
    'Flash sale',
    'forest',
    ['bold', '24 hours only', 'Then it is over.', 'Shop now'],
    ['cover', 'It ends tonight', 'Last call.', 'Shop now'],
    'Live now. Ends tonight'
  ),
  'buy-more-save-more': card(
    'Buy more, save more',
    'stone',
    ['grid', 'Buy more, save more', '', 'Build your order'],
    [
      'letter',
      'Build your order',
      'Hi,\n\nThe more you add, the more you save.\n\nHere is how to get there.'
    ],
    'The offer is live'
  ),
  'free-shipping': card(
    'Free shipping',
    'soft',
    ['bold', 'Free shipping today', 'On every order.', 'Shop now'],
    ['photo', 'It ships free', 'Today only.', 'Shop now'],
    'Free shipping ends tonight'
  ),
  'gift-with-purchase': card(
    'Free gift',
    'lime',
    [
      'photo',
      'A gift with your order',
      'Yours free, while they last.',
      'Get the gift'
    ],
    ['bold', 'Gifts are running out', 'A few are left.', 'Get yours'],
    'Your free gift is waiting'
  ),
  'mystery-sale': card(
    'Mystery discount',
    'forest',
    ['bold', 'What did you get?', 'Tap to see your discount.', 'Reveal it'],
    [
      'letter',
      'Did you look yet?',
      'Hi,\n\nYour discount is still a secret.\n\nIt takes one tap.'
    ],
    'Tap to see your discount'
  ),
  'vip-early-access': card(
    'VIP early access',
    'stone',
    ['cover', 'You are in first', 'Before everyone else.', 'Shop early'],
    [
      'letter',
      'You are on the list',
      'Hi,\n\nYou get in before everyone.\n\nThe link comes on Thursday.'
    ],
    'You are in. Here is your link'
  ),
  clearance: card(
    'Clearance',
    'lime',
    ['grid', 'Last of the season', '', 'Shop clearance'],
    ['bold', 'New markdowns', 'More just got cheaper.', 'See them'],
    'Last day of clearance'
  ),
  bfcm: card(
    'Black Friday',
    'forest',
    [
      'bold',
      'Black Friday is here',
      'Our biggest sale of the year.',
      'Shop now'
    ],
    ['cover', 'You are in early', 'A day before everyone.', 'Shop early'],
    'Black Friday is live'
  ),
  'holiday-gifting': card(
    'Holiday gifts',
    'soft',
    ['grid', 'Gifts they will love', '', 'See the gifts'],
    ['photo', 'Order by tomorrow', 'To have it in time.', 'Shop gifts'],
    'Last day to ship in time'
  ),
  valentines: card(
    'Valentine’s Day',
    'stone',
    ['photo', 'For someone you love', 'Gifts they will keep.', 'Shop gifts'],
    ['bold', 'Last day to ship', 'So it arrives in time.', 'Order today'],
    'Order today to have it in time'
  ),
  'mothers-day': card(
    'Mother’s Day',
    'lime',
    ['photo', 'For mom', 'Gifts she will really use.', 'Shop gifts'],
    ['bold', 'Last day to ship', 'So it arrives in time.', 'Order today'],
    'Order today to have it in time'
  ),
  'fathers-day': card(
    'Father’s Day',
    'forest',
    ['photo', 'For dad', 'Gifts he will really use.', 'Shop gifts'],
    ['bold', 'Last day to ship', 'So it arrives in time.', 'Order today'],
    'Order today to have it in time'
  ),
  'new-year': card(
    'New year',
    'soft',
    ['cover', 'Start fresh', 'A new year, a new routine.', 'Start here'],
    ['photo', 'Your new routine', 'Small steps, every day.', 'See how'],
    'Happy new year from all of us'
  ),
  'brand-birthday': card(
    'Brand birthday',
    'lime',
    ['bold', 'It is our birthday', 'Come celebrate with us.', 'Join in'],
    [
      'letter',
      'It is almost our birthday',
      'Hi,\n\nWe turn another year older this week.\n\nThere is something for you too.'
    ],
    'It is our birthday today'
  ),
  'founder-story': card(
    'Founder story',
    'stone',
    [
      'letter',
      'Why I started',
      'Hi,\n\nI could not find the one I wanted.\n\nSo I made it at my kitchen table.'
    ],
    ['photo', 'How it is made', 'Step by step.', 'Read more']
  ),
  'how-to-series': card(
    'How-to series',
    'soft',
    ['photo', 'Start here', 'Three easy steps.', 'See how'],
    [
      'letter',
      'Common mistakes',
      'Hi,\n\nMost people use too much.\n\nHere is what to do instead.'
    ]
  ),
  'customer-stories': card(
    'Customer stories',
    'forest',
    ['cover', 'In their words', 'What customers tell us.', 'Read them'],
    [
      'letter',
      'One customer, one story',
      'Hi,\n\nThis note made our week.\n\nWe asked if we could share it.'
    ]
  ),
  giveaway: card(
    'Giveaway',
    'lime',
    ['photo', 'Win this', 'It takes one minute to enter.', 'Enter now'],
    ['bold', 'Last day to enter', 'We pick a winner tomorrow.', 'Enter now'],
    'The giveaway is open. You in?'
  ),
  'give-back': card(
    'Give-back week',
    'stone',
    ['cover', 'Every order gives back', 'All this week.', 'Take part'],
    [
      'letter',
      'Where the money goes',
      'Hi,\n\nA part of every order this week goes to a good cause.\n\nHere is how it helps.'
    ],
    'Last day to take part'
  ),
  'win-back': card(
    'We miss you',
    'soft',
    [
      'photo',
      'New since you left',
      'A few things you have not seen.',
      'See what is new'
    ],
    [
      'letter',
      'It has been a while',
      'Hi,\n\nWe have not seen you in some time.\n\nIs everything okay? Just reply.'
    ],
    'We miss you. Come say hi'
  ),
  'vip-thanks': card(
    'Best customers',
    'forest',
    ['photo', 'A gift for you', 'Because you keep coming back.', 'Open it'],
    [
      'letter',
      'Thank you',
      'Hi,\n\nYou are one of our best customers.\n\nWe wanted to say it properly.'
    ],
    'Your gift is still here'
  ),
  referral: card(
    'Refer a friend',
    'lime',
    [
      'photo',
      'Share and you both save',
      'One for you, one for a friend.',
      'Get your link'
    ],
    [
      'letter',
      'Here is your link',
      'Hi,\n\nSend this to a friend.\n\nYou both get something.'
    ],
    'Your link is ready to share'
  )
}

export type SavedCard = { id: string; card: unknown; revision: number }
export type SequenceShelf = {
  /** Every card, hidden ones left out, in the library's order. */
  cards: SequenceCard[]
  /** The cards the Campaigns page shows first. */
  first: SequenceCard[]
}

/** Messages and days at the Balanced level, as the planner sets them up. */
function size(playbook: Playbook) {
  const messages = touchpointsFor(playbook, 'balanced').filter(
    (message) => !message.needsNonOpeners
  )
  const first = messages[0]?.day ?? 0
  const last = messages.at(-1)?.day ?? first
  return { messages: messages.length, days: last - first + 1 }
}

/**
 * Every sequence's card: the saved one, or the original when none is saved
 * or the saved one is not usable.
 */
export function sequenceCards(saved: readonly SavedCard[] = []) {
  const byId = new Map(saved.map((row) => [row.id, row]))
  return playbooks.map((playbook): SequenceCard => {
    const row = byId.get(playbook.id)
    const parsed = row ? sequenceCardSchema.safeParse(row.card) : null
    const original =
      originalCards[playbook.id] ??
      card(
        playbook.name.slice(0, cardLimits.name),
        'stone',
        ['photo', playbook.name.slice(0, cardLimits.headline)],
        ['letter', playbook.summary.slice(0, cardLimits.headline)]
      )
    return {
      ...(parsed?.success ? parsed.data : original),
      id: playbook.id,
      category: playbook.category,
      ...size(playbook),
      revision: row?.revision ?? 0,
      changed: !!row?.card
    }
  })
}

/** What a store sees: no hidden cards, and always four first ones. */
export function sequenceShelf(
  all: readonly SequenceCard[] = sequenceCards(),
  first: readonly string[] = originalFirstCards
): SequenceShelf {
  const cards = all.filter((c) => !c.hidden)
  const order = [
    ...new Set([...first, ...originalFirstCards, ...cards.map((c) => c.id)])
  ]
  return {
    cards,
    first: order
      .flatMap((id) => cards.find((c) => c.id === id) ?? [])
      .slice(0, firstCardCount)
  }
}

/** Search finds a sequence by its card's name as well as by the library. */
export function searchCards(
  cards: readonly SequenceCard[],
  query: string,
  category: PlaybookCategory | 'popular' | 'all' = 'all'
) {
  const wanted = query.trim().toLowerCase()
  const found = new Set(searchPlaybooks(query, category).map((p) => p.id))
  return cards.filter(
    (c) =>
      found.has(c.id) || (!!wanted && c.name.toLowerCase().includes(wanted))
  )
}

export const cardMeta = ({ messages, days }: SequenceCard) =>
  `${messages} message${messages === 1 ? '' : 's'} in ${days} day${days === 1 ? '' : 's'}`

/** The store's own look on the small emails. */
export type CardBrand = {
  name: string
  /** The store's main color, "#rrggbb". */
  color: string
  /** https photos, best sellers first; empty shows the sample product. */
  photos: string[]
}
export const sampleBrand: CardBrand = {
  name: 'Your store',
  color: '#12382b',
  photos: []
}
const samplePhoto = '/art/sample-product.svg'

/** White or near-black, whichever reads better on this color. */
export function inkOn(color: string) {
  const channel = (at: number) => {
    const v = parseInt(color.slice(at, at + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  const light = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
  return 1.05 / (light + 0.05) >= (light + 0.05) / 0.0565
    ? '#ffffff'
    : '#0f1410'
}

/** Both pictures of one save together: the host refuses a larger request. */
export const maxCardPictures = 4_000_000
export const cardPictureBucket = 'sequence-card-pictures'
export const cardPictureUrl = (id: string) =>
  `/api/sequence-cards/picture/${id}`

/** A photo at about the size a card draws it, where the store's host can. */
export function smallPhoto(url: string) {
  try {
    const at = new URL(url)
    if (at.protocol !== 'https:') return null
    if (
      at.hostname === 'cdn.shopify.com' ||
      at.pathname.startsWith('/cdn/shop/')
    )
      at.searchParams.set('width', '480')
    return at.href
  } catch {
    return null
  }
}

/**
 * Photos of real goods, in the order given: an add-on (shipping protection,
 * a gift card) or a drawing (.svg) never stands on a card.
 */
export function cardPhotos(
  products: readonly { title: string; image_url: string | null }[]
) {
  const photos = products.flatMap((p) => {
    const url =
      p.image_url &&
      !isNonProduct({ title: p.title }) &&
      !/\.svg(\?|$)/i.test(p.image_url)
        ? smallPhoto(p.image_url)
        : null
    return url ? [url] : []
  })
  return [...new Set(photos)]
}

/** The photos one small email shows; neighbors start at different ones. */
export function mailPhotos(
  shown: CardMail,
  brand: CardBrand,
  start: number
): string[] {
  const count = shown.layout === 'letter' ? 0 : shown.layout === 'grid' ? 4 : 1
  const own = shown.picture ? [cardPictureUrl(shown.picture)] : []
  const pool = brand.photos.length ? brand.photos : [samplePhoto]
  return Array.from(
    { length: count },
    (_, i) => own[i] ?? pool[(start + i) % pool.length]!
  )
}
