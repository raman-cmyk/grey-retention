import type { BillProblem } from '@/features/audiences/bill-check'
import type { AudiencesView } from '@/features/audiences/read-model'
import { billSaving, type EmailTier } from './klaviyo-plan'

/**
 * AUD-HOME-002: what the Home "Lower your Klaviyo bill" card shows. Pure,
 * for tests. Null hides the card: nothing to save (same tier, nobody to
 * suppress), or nothing to say yet that the owner can act on.
 */
export type SavingsCard =
  | { state: 'connect'; reconnect: boolean }
  | { state: 'checking' }
  | { state: 'counting'; sample: boolean }
  | {
      state: 'saves'
      sample: boolean
      people: number
      from: EmailTier
      to: EmailTier
      usdPerMonth: number
    }
  | { state: 'unpriced'; sample: boolean; people: number }
  | { state: 'fix'; problem: 'no_usage_access' | 'no_segment_access' }
  | { state: 'writes_off' }
  | { state: 'segment_changed' }

export function savingsCard(
  view: AudiencesView,
  owner: boolean
): SavingsCard | null {
  if (view.state === 'not_connected' || view.state === 'reconnect')
    return owner
      ? { state: 'connect', reconnect: view.state === 'reconnect' }
      : null
  if (view.state === 'reading') return { state: 'checking' }
  if (view.state !== 'ready') return null
  const bill = view.insights.bill
  // A read from before the bill check existed: the next read adds it.
  if (!bill) return view.refreshing ? { state: 'checking' } : null
  const sample = view.sample

  if (bill.segment && bill.active !== null) {
    const saving = billSaving({
      active: bill.active,
      planProfiles: bill.planProfiles,
      monthlySends: bill.monthlySends,
      suppressible: bill.segment.people,
      priceable: bill.priceable === true
    })
    if (saving.kind === 'counting') return { state: 'counting', sample }
    if (saving.kind === 'saves')
      return {
        state: 'saves',
        sample,
        people: saving.people,
        from: saving.from,
        to: saving.to,
        usdPerMonth: saving.usdPerMonth
      }
    if (saving.kind === 'unpriced')
      return { state: 'unpriced', sample, people: saving.people }
    return null
  }
  return problemCard(bill.problem, owner)
}

function problemCard(
  problem: BillProblem | null,
  owner: boolean
): SavingsCard | null {
  if (problem === 'no_usage_access' || problem === 'no_segment_access')
    return owner ? { state: 'fix', problem } : null
  if (problem === 'writes_off') return owner ? { state: 'writes_off' } : null
  if (problem === 'segment_changed')
    return owner ? { state: 'segment_changed' } : null
  // No email activity yet, or Klaviyo failed this time: nothing to act on.
  return null
}
