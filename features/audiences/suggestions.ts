/** What to send each audience idea, on Audiences and on Campaigns. */
export const campaignSuggestions: Record<
  string,
  { label: string; query: string }
> = {
  due_second: {
    label: 'Try a bestseller or a reason to come back',
    query: 'bestsellers'
  },
  third_order: {
    label: 'Introduce their next favourite',
    query: 'bestsellers'
  },
  overdue: {
    label: 'Bring them back with a personal note',
    query: 'founder note'
  },
  vip_quiet: {
    label: 'Give them a personal invitation',
    query: 'founder note'
  },
  clicked_not_bought: {
    label: 'Build trust with reviews and bestsellers',
    query: 'reviews bestsellers'
  },
  full_price: {
    label: 'Share new arrivals without a discount',
    query: 'new arrivals'
  },
  next_product: {
    label: 'Show them what pairs with their purchase',
    query: 'bestsellers'
  }
}
