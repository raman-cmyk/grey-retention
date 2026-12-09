export const billingCurrencies = [
  'USD',
  'CAD',
  'GBP',
  'EUR',
  'AUD',
  'NZD'
] as const
type BillingCurrency = (typeof billingCurrencies)[number]

const integer = (value: string) =>
  /^\d{1,9}$/.test(value) ? Number(value) : null

function priceMinor(value: string) {
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(value)) return null
  const [whole, cents = ''] = value.split('.')
  return Number(whole) * 100 + Number(cents.padEnd(2, '0'))
}

export function estimateSavings(input: {
  active: string
  suppress: string
  currentPrice: string
  lowerPrice: string
  profileLimit: string
  monthlySends: string
  sendLimit: string
  currency: string
}) {
  const active = integer(input.active)
  const suppress = integer(input.suppress)
  const currentPrice = priceMinor(input.currentPrice)
  const lowerPrice = priceMinor(input.lowerPrice)
  const profileLimit = integer(input.profileLimit)
  const monthlySends = integer(input.monthlySends)
  const sendLimit = integer(input.sendLimit)
  const currency = billingCurrencies.find((code) => code === input.currency)
  if (
    active === null ||
    suppress === null ||
    currentPrice === null ||
    lowerPrice === null ||
    profileLimit === null ||
    monthlySends === null ||
    sendLimit === null ||
    !currency
  )
    return {
      kind: 'invalid',
      message:
        'Enter whole numbers for profiles and sends, and prices with up to two decimal places.'
    } as const

  if (suppress > active)
    return {
      kind: 'invalid',
      message:
        'Profiles to suppress must be within your current active profile count.'
    } as const

  const remaining = active - suppress
  if (remaining > profileLimit || monthlySends > sendLimit)
    return {
      kind: 'does_not_fit',
      remaining,
      profilesOver: Math.max(0, remaining - profileLimit),
      sendsOver: Math.max(0, monthlySends - sendLimit)
    } as const

  return {
    kind: 'fits',
    remaining,
    savingMinor: Math.max(0, currentPrice - lowerPrice),
    currency
  } as const
}

export function monthlySavingsAmount(minor: number, currency: BillingCurrency) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: minor % 100 === 0 ? 0 : 2
  }).format(minor / 100)
}
