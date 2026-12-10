/**
 * ADM-PLANS: the store's plan stops new emails (its hint): the emails of
 * this cycle are used up, the trial ended or the plan was cancelled.
 */
export function planStop(
  error: { code?: string; hint?: string } | null
): string | null {
  if (error?.code !== 'PT409') return null
  if (error.hint === 'plan_email_limit')
    return 'Your plan’s emails for this cycle are used up. They start again with your next cycle, or ask GROS support about a bigger plan.'
  if (error.hint === 'plan_trial_ended')
    return 'Your free trial has ended. Ask GROS support to start your plan.'
  if (error.hint === 'plan_cancelled')
    return 'Your plan is cancelled, so new emails cannot be created. Ask GROS support to start it again.'
  return null
}
