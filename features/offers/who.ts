import { offerWithinLimit, shopperGroups, type ShopperGroup } from './plan'
import type { LivePopupOffer, OffersView } from './page'
import { offerCards, type OfferCard } from './words'

/** One line of "Who gets what", as saved. */
export type WhoGets = {
  key: 'visitor' | ShopperGroup
  name: string
  who: string | null
  /** What they get; null is no offer. */
  card: OfferCard | null
  /** `same`: what a new visitor gets. `gone`: the choice ended. */
  state: 'own' | 'same' | 'gone'
}

/** May this card be given now, within both limits, and does it work? */
export const cardFits = (card: OfferCard, view: OffersView) =>
  card.problem
    ? false
    : card.percent !== null
      ? card.percent <= (view.capPercent ?? 0)
      : offerWithinLimit({ cost: card.cost! }, view.plan?.maxCost ?? null)

/** Who gets which offer; empty until the owner confirmed his offers. */
export function whoGetsWhat(
  view: OffersView,
  money: (n: number) => string
): WhoGets[] {
  const plan = view.plan
  if (!plan) return []
  const cards = offerCards(view).filter((c) => cardFits(c, view))
  const find = (id: string) => cards.find((c) => c.id === id) ?? null
  const choice = plan.newVisitor
  const main = choice.kind === 'none' ? null : find(choice.id)
  const order: ShopperGroup[] = ['leaving', 'big_cart', 'bought']
  return [
    {
      key: 'visitor',
      name: 'New visitor',
      who: null,
      card: main,
      state: choice.kind !== 'none' && !main ? 'gone' : 'own'
    },
    ...order.map((key): WhoGets => {
      const group = shopperGroups.find((g) => g.key === key)!
      const own = plan.groups.find((g) => g.group === key)
      const card = own ? find(own.id) : main
      return {
        key,
        name: group.name,
        who: own?.over ? `Cart of ${money(own.over)} or more` : group.who,
        card,
        state: own ? (card ? 'own' : 'gone') : 'same'
      }
    })
  ]
}

/** Every offer a live popup is giving, whoever gets it. */
export const givenBy = (popup: LivePopupOffer): string[] => [
  ...(popup.offerId ? [popup.offerId] : []),
  ...Object.values(popup.groups)
]
