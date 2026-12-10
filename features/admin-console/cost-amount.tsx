import { dollars } from './money'
import { Two } from './ui'

type Amount = {
  costMicro?: number
  knownCalls?: number
  runs?: number
  calls?: number
  estimatedMicro?: number
  unclassifiedMicro?: number
  unclassifiedCalls?: number
}

/** Usage-priced costs are separate from lost replies and legacy budget charges. */
export function costNotes(amount: Amount | undefined) {
  return [
    amount?.estimatedMicro
      ? `${dollars(amount.estimatedMicro)} unconfirmed`
      : null,
    amount?.unclassifiedCalls
      ? `${dollars(amount.unclassifiedMicro ?? 0)} unclassified (${amount.unclassifiedCalls} calls)`
      : null
  ]
    .filter(Boolean)
    .join(' · ')
}

export function CostAmount({
  amount,
  available
}: {
  amount?: Amount
  available: boolean
}) {
  if (!available) return <>Unavailable</>
  return (
    <Two
      main={
        amount?.knownCalls === 0 && (amount.runs ?? amount.calls ?? 0) > 0
          ? amount.estimatedMicro
            ? 'Unconfirmed'
            : 'Unknown'
          : dollars(amount?.costMicro ?? 0)
      }
      sub={costNotes(amount) || null}
    />
  )
}
