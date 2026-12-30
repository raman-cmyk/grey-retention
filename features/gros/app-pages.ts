import type { ToolObservation } from './agent-contract'

/**
 * GROS-SMART-001: the pages Ask GROS may send the owner to. The model only
 * picks an address from this list, or one a tool gave it for a saved email;
 * the words on the link are always ours, and anything else is dropped.
 */
export const appPages = [
  {
    href: '/plan',
    label: 'Campaigns',
    does: 'the email calendar; Send an email, Launch a sequence, plan a month; open, edit, schedule, pull back or delete an email'
  },
  {
    href: '/plan/review',
    label: 'Emails to review',
    does: 'finished emails waiting for him, one after the other'
  },
  {
    href: '/journey',
    label: 'Flows',
    does: 'automatic emails (welcome, abandoned cart, after a purchase, win-back) and what each earned; make one, or open one to see each message and, as the owner, change it with Edit'
  },
  {
    href: '/audiences',
    label: 'Audiences',
    does: 'who his customers are, segments and lists; describe a new segment in his own words'
  },
  {
    href: '/popups',
    label: 'Popups',
    does: 'signup popups for his website: make one, open one to change it by chat, see its signups and what visitors answered, turn it on or off'
  },
  {
    href: '/inspiration',
    label: 'Competitors',
    does: 'brands he follows and their emails; follow a new brand'
  },
  {
    href: '/brand',
    label: 'Brand',
    does: 'what GROS knows about the brand'
  },
  {
    href: '/brand/offers',
    label: 'Offers',
    does: 'what the store gives shoppers: his limit, his offers with their codes, who gets which'
  },
  {
    href: '/brand/products',
    label: 'Products',
    does: 'the products GROS may put in emails'
  },
  {
    href: '/brand/photos',
    label: 'Photos',
    does: 'product and brand photos; upload new ones'
  },
  {
    href: '/brand/voice',
    label: 'Voice',
    does: 'how the brand writes'
  },
  {
    href: '/brand/rules',
    label: 'Do’s and don’ts',
    does: 'the owner’s own hard rules for every email, such as a word never to use; add, change or remove one'
  },
  {
    href: '/brand/look',
    label: 'Look',
    does: 'logo, colors and fonts'
  },
  {
    href: '/brand/angles',
    label: 'Angles',
    does: 'the reasons to buy; approve or remove one'
  },
  {
    href: '/brand/footer',
    label: 'Email footer',
    does: 'the footer of every email: links, address, social'
  },
  {
    href: '/brand#needs',
    label: 'What GROS needs',
    does: 'everything missing or broken, each with its fix'
  },
  {
    href: '/learned',
    label: 'Learned',
    does: 'the do’s and don’ts GROS learned; remove or pin one'
  },
  {
    href: '/gros/work',
    label: 'Saved work',
    does: 'drafts, plans and reports made in chat'
  },
  {
    href: '/settings?section=connections',
    label: 'Connections',
    does: 'connect or reconnect Klaviyo, Shopify and Claude'
  },
  {
    href: '/settings?section=team',
    label: 'Team',
    does: 'invite a person or change what they may do'
  },
  {
    href: '/settings?section=credits',
    label: 'Credits',
    does: 'credits left and what used them'
  },
  {
    href: '/settings?section=campaigns',
    label: 'Campaign rules',
    does: 'the list of discount codes emails may use, add or remove one; the biggest discount and the margin to keep'
  },
  {
    href: '/settings/holidays',
    label: 'Holidays',
    does: 'the brand’s own events and holidays, used in planning, and the days he is closed: see and delete them'
  },
  {
    href: '/settings',
    label: 'Settings',
    does: 'store timezone, help'
  }
] as const

/** The app guide in the instructions, one page a line. */
export const appGuide = appPages
  .map((page) => `${page.href} ${page.label}: ${page.does}.`)
  .join('\n')

/** An address inside the app, as a tool hands it over. */
const inside = /^\/(?!\/)[a-zA-Z0-9/?=&_%#.-]*$/
const maxLinks = 3

/** Reads that write their own addresses; other results are outside data. */
const linking = new Set<ToolObservation['tool']['name']>([
  'calendar',
  'sent_emails',
  'flow_results',
  'customers',
  'store_status',
  'learned',
  'earlier_chats',
  'popup_results'
])

/** The links of saved items a tool returned: `{open: '/plan/…', title}`. */
function openedItems(value: unknown, found: Map<string, string>, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 6) return
  if (Array.isArray(value)) {
    for (const item of value) openedItems(item, found, depth + 1)
    return
  }
  const row = value as Record<string, unknown>
  if (typeof row.open === 'string' && inside.test(row.open)) {
    const name = [row.title, row.name, row.what].find(
      (v): v is string => typeof v === 'string' && v.trim().length > 0
    )
    if (name && !found.has(row.open)) found.set(row.open, name.trim())
  }
  for (const child of Object.values(row)) openedItems(child, found, depth + 1)
}

/** What the model asked to open, checked: known pages and read items only. */
export function pageLinks(
  asked: readonly string[] | undefined,
  observations: readonly Pick<ToolObservation, 'data' | 'tool'>[]
): { label: string; href: string }[] {
  if (!asked?.length) return []
  const items = new Map<string, string>()
  for (const { data, tool } of observations)
    if (linking.has(tool.name)) openedItems(data, items)
    else if (tool.name === 'flow_detail') {
      // It can also hold Klaviyo's own answer: only what we wrote on top.
      const { open, name, flows } = (data ?? {}) as Record<string, unknown>
      openedItems({ open, name, flows }, items)
    }
  const links: { label: string; href: string }[] = []
  for (const href of new Set(asked.map((value) => value.trim()))) {
    if (links.length >= maxLinks) break
    const page = appPages.find((p) => p.href === href)
    const label = page?.label ?? items.get(href)
    if (label) links.push({ href, label: `Open ${label}`.slice(0, 120) })
  }
  return links
}
