import type { JourneyEvents } from '@/features/journey/people'
import type { CustomerData, RawEvent, RawOrder } from './insights'

/**
 * AUD-INSIGHTS-001: the made-up store behind the Audiences page in sample
 * mode (fake adapters, or a sample Klaviyo connection). Seeded, so the same
 * day always shows the same numbers; the page labels it sample data.
 */
const products = [
  ['Field jacket', 189],
  ['Merino base layer', 79],
  ['Trail cap', 29],
  ['Wool socks, 3 pack', 34],
  ['Rain shell', 149],
  ['Canvas tote', 45],
  ['Fleece pullover', 99]
] as const

/** A small seeded random number generator (mulberry32). */
function seeded(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const dayMs = 86_400_000

export function sampleCustomerData(now: number): CustomerData {
  // The same numbers all day long.
  const day = Math.floor(now / dayMs)
  const rand = seeded(day * 7919)
  const pick = <T>(list: readonly T[]) =>
    list[Math.floor(rand() * list.length)]!
  const orders: RawOrder[] = []
  const clicks: RawEvent[] = []
  const refunds: RawEvent[] = []
  const customers = 1840
  for (let i = 0; i < customers; i++) {
    const profile = `sample-${i}`
    // More customers lately: the store is growing.
    const age = Math.floor(730 * Math.pow(rand(), 1.35))
    let at = now - age * dayMs - Math.floor(rand() * dayMs)
    // Socks and caps bring people back; jackets less so.
    const firstProduct = pick(products)
    const loyalty =
      firstProduct[0] === 'Wool socks, 3 pack'
        ? 0.46
        : firstProduct[0] === 'Merino base layer'
          ? 0.38
          : firstProduct[0] === 'Field jacket'
            ? 0.2
            : 0.27
    let n = 0
    for (;;) {
      const items =
        n === 0
          ? [firstProduct[0]]
          : rand() < 0.35 && firstProduct[0] !== 'Merino base layer'
            ? ['Merino base layer']
            : [pick(products)[0]]
      if (rand() < 0.3) items.push(pick(products)[0])
      const unique = [...new Set(items)]
      const value = unique
        .map((name) => products.find((p) => p[0] === name)![1])
        .reduce((a, b) => a + b, 0)
      const discounted = rand() < (n === 0 ? 0.42 : i % 5 === 0 ? 0 : 0.18)
      orders.push({
        profile,
        at,
        value: discounted ? Math.round(value * 0.85 * 100) / 100 : value,
        items: unique,
        discounted
      })
      if (rand() < 0.04) refunds.push({ profile, at: at + 9 * dayMs })
      n++
      const chance =
        n === 1 ? loyalty : Math.min(0.72, loyalty + 0.12 * n + 0.1)
      if (rand() > chance) break
      // The gap to the next order: weeks to months.
      const gap = Math.max(
        4,
        Math.round(-Math.log(1 - rand()) * (n === 1 ? 52 : 70))
      )
      at += gap * dayMs + Math.floor(rand() * dayMs)
      // This is the next candidate's date; the last valid order is already
      // saved above. Do not remove it when the next order would be in future.
      if (at > now) break
    }
    // Recent buyers click more.
    const lastAt = orders[orders.length - 1]!.at
    const clickChance = now - lastAt < 180 * dayMs ? 0.55 : 0.12
    if (rand() < clickChance)
      clicks.push({ profile, at: now - Math.floor(rand() * 180) * dayMs })
  }
  // Subscribers who have clicked but never ordered.
  for (let i = 0; i < 420; i++)
    clicks.push({
      profile: `sample-lead-${i}`,
      at: now - Math.floor(Math.pow(rand(), 1.6) * 180) * dayMs
    })
  return {
    now,
    currency: 'USD',
    orders: orders.filter((o) => o.at <= now),
    ordersComplete: true,
    windowDays: 730,
    clicks,
    clicksComplete: true,
    clickDays: 180,
    refunds,
    segments: [
      {
        id: 'SAMPLE1',
        name: 'Engaged, last 90 days',
        people: 6120,
        active: true,
        starred: true
      },
      {
        id: 'SAMPLE2',
        name: 'VIP customers',
        people: 214,
        active: true,
        starred: false
      },
      {
        id: 'SAMPLE3',
        name: 'Purchased in the last 30 days',
        people: 188,
        active: true,
        starred: false
      },
      {
        id: 'SAMPLE4',
        name: 'Unengaged 180 days',
        people: 3480,
        active: true,
        starred: false
      },
      {
        id: 'SAMPLE5',
        name: 'Browse abandoners',
        people: 742,
        active: true,
        starred: false
      }
    ],
    lists: [
      { id: 'SAMPLEL1', name: 'Newsletter', people: 12840 },
      { id: 'SAMPLEL2', name: 'Website pop-up', people: 5310 },
      { id: 'SAMPLEL3', name: 'Back in stock', people: 402 }
    ]
  }
}

/** FLOW-112: made-up people for the other groups of the Customer journey. */
export function sampleJourneyEvents(now: number): JourneyEvents {
  const some = (who: string, count: number, days: number) => ({
    events: Array.from({ length: count }, (_, i) => ({
      profile: `sample-${who}-${i}`,
      at: now - ((i % days) + 1) * dayMs + 1
    })),
    complete: true
  })
  return {
    signedUp: some('joined', 2410, 89),
    left: some('left', 640, 29),
    subStarted: some('sub', 310, 700),
    subEnded: { events: [], complete: true },
    orders: { events: [], complete: true }
  }
}
