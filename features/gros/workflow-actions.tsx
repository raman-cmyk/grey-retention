'use client'
import { ActionButton } from '@/components/gros/action'
import { startPlan } from '@/features/plan/strategy/actions'
import { createEmail } from '@/features/email/build/actions'
import { GrosButton } from './gros-button'
import type { RichAnswer } from './answer'

/** Display proposals never execute themselves. Existing server actions
 * re-check ownership, tenant, dates, versions, offers and the write lock. */
export function WorkflowActions({
  actions,
  chat,
  owner
}: {
  actions: NonNullable<RichAnswer['actions']>
  chat?: string
  owner: boolean
}) {
  if (!owner) return null
  return (
    <div className="my-5 flex flex-wrap items-start gap-3">
      {actions.map((action, i) => {
        if (action.kind === 'start_plan')
          return (
            <ActionButton
              key={i}
              action={startPlan}
              label="Plan next 15 days"
              kind="outline"
            />
          )
        if (action.kind === 'build_email' && action.run && action.slot !== null)
          return (
            <ActionButton
              key={i}
              action={createEmail}
              label="Build this email"
              kind="outline"
              fields={{
                run: action.run,
                slot: String(action.slot),
                mode: 'scratch'
              }}
            />
          )
        if (
          action.kind === 'change_goal' &&
          chat &&
          action.campaign &&
          action.value
        )
          return (
            <GrosButton
              key={i}
              label="Review goal change"
              kind="outline"
              fields={{
                kind: 'ask',
                chat,
                campaign: action.campaign,
                intent: 'edit_goal',
                value: action.value,
                question: `Change the campaign goal to: ${action.value}`
              }}
            />
          )
        return null
      })}
    </div>
  )
}
