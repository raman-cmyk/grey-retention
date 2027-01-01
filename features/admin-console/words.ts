/**
 * ADM-CONSOLE: the admin screens' plain words: roles, the admin log's
 * actions and the database's refusals.
 */
export const adminRoleLabel = {
  super_admin: 'Super admin',
  admin: 'Admin'
} as const
export const adminRoleHelp = {
  super_admin:
    'Everything, including the admin team, switching accounts off, plans and prompts.',
  admin: 'Stores, users, support and operations. Not the admin team.'
} as const

export const storeRoleLabel = {
  owner: 'Owner',
  admin: 'Manager',
  staff: 'Staff'
} as const

type Detail = Record<string, unknown>
const label = (labels: Record<string, string>) => (v: unknown) =>
  typeof v === 'string' ? (labels[v] ?? v) : ''
/** A store role (admin is a Manager there) and an admin team role. */
const role = label(storeRoleLabel)
const teamRole = label(adminRoleLabel)

/** One admin log line in words: "Invited a@b.com as Admin". */
const money = (micro: unknown) =>
  typeof micro === 'number' ? `$${(micro / 1_000_000).toFixed(2)}` : 'unknown'

/** "section-tagger" as "Section tagger". */
const agentName = (key: string) =>
  (key.charAt(0).toUpperCase() + key.slice(1))
    .replaceAll('-', ' ')
    .replace(/^Gros /, 'GROS ')
const tierName: Record<string, string> = {
  label: 'Labels',
  copy: 'Writing',
  plan: 'Planning',
  review: 'Checking'
}

/** A billing status in words: "trial for 14 days", "past due". */
/** A block kind in words: "product grid". */
export const blockWord = (kind: unknown) =>
  typeof kind === 'string' ? kind.replaceAll('_', ' ') : 'library'

export function billingName(status: unknown, trialDays?: unknown) {
  switch (status) {
    case 'trial':
      return typeof trialDays === 'number'
        ? `trial for ${trialDays} ${trialDays === 1 ? 'day' : 'days'}`
        : 'trial'
    case 'paying':
      return 'paying'
    case 'past_due':
      return 'past due'
    case 'free':
      return 'free'
    case 'cancelled':
      return 'cancelled'
    default:
      return 'no status'
  }
}

export function auditWords(
  action: string,
  target: string | null,
  detail: Detail
): string {
  const who = target ?? 'someone'
  switch (action) {
    case 'store_note_added':
      return `Added an internal note for ${who}`
    case 'store_limits_changed':
      return `Changed ${who}’s cycle limits: ${money(detail.allocationMicro)} of free credits, ${money(detail.dailyMicro)} daily${typeof detail.reason === 'string' ? ` · ${detail.reason}` : ''}`
    case 'admin_invited':
      return `Invited ${who} to the admin team as ${teamRole(detail.role)}`
    case 'admin_invite_cancelled':
      return `Cancelled the admin invite for ${who}`
    case 'admin_invite_accepted':
      return `${who} joined the admin team as ${teamRole(detail.role)}`
    case 'admin_changed':
      return detail.toActive === false
        ? `Switched ${who} off the admin team`
        : detail.fromActive === false
          ? `Switched ${who} back on as ${teamRole(detail.toRole)}`
          : `Made ${who} ${teamRole(detail.toRole)}`
    case 'store_created':
      return detail.ownerAdded
        ? `Created the store ${who} with ${String(detail.owner)} as owner`
        : `Created the store ${who} and invited ${String(detail.owner)} as owner`
    case 'store_updated':
      return `Changed the store ${who}`
    case 'store_paused':
      return `Paused the store ${who}`
    case 'store_reopened':
      return `Reopened the store ${who}`
    case 'member_added':
      return `Added ${who} as ${role(detail.role)}`
    case 'member_invited':
      return `Invited ${who} as ${role(detail.role)}`
    case 'member_changed':
      return detail.toStatus === 'inactive'
        ? `Switched ${who} off this store`
        : detail.fromStatus === 'inactive'
          ? `Switched ${who} back on as ${role(detail.toRole)}`
          : `Made ${who} ${role(detail.toRole)}`
    case 'invite_renewed':
      return `Renewed the invite for ${who}`
    case 'invite_cancelled':
      return `Cancelled the invite for ${who}`
    case 'ai_cap_changed':
      return `Changed GROS’s own daily AI cap from ${money(detail.fromMicro)} to ${money(detail.toMicro)}`
    case 'user_switched_off':
      return `Switched off the account ${who}`
    case 'support_started':
      return `Opened ${who} as support for ${String(detail.hours)} ${detail.hours === 1 ? 'hour' : 'hours'}: ${String(detail.reason)}`
    case 'support_ended':
      return `Ended the support visit to ${who}`
    case 'support_ended_by_store':
      return `The store ${who} ended GROS support’s visit`
    case 'prompt_saved':
      return `Saved version ${String(detail.version)} of the ${agentName(who)} instructions${typeof detail.purpose === 'string' && tierName[detail.purpose] ? ` (tier ${tierName[detail.purpose]})` : ''}${detail.note ? `: ${String(detail.note)}` : ''}`
    case 'prompt_used':
      return `Put version ${String(detail.version)} of the ${agentName(who)} instructions back in use`
    case 'prompt_reset':
      return `Put the ${agentName(who)} back on its instructions in code`
    case 'plan_created':
      return `Created the plan ${who}`
    case 'plan_changed':
      return detail.active === false && detail.wasActive !== false
        ? `Retired the plan ${who}`
        : `Changed the plan ${who}`
    case 'credits_adjusted': {
      const micro = Number(detail.amountMicro)
      return `${micro < 0 ? 'Removed' : 'Added'} ${money(Math.abs(micro))} of credits ${micro < 0 ? 'from' : 'for'} ${who}${detail.reason ? `: ${String(detail.reason)}` : ''}`
    }
    case 'credit_markup_changed':
      return `Changed what $1.00 of real AI uses from ${money(Number(detail.from) * 10_000)} to ${money(Number(detail.to) * 10_000)} of credits`
    case 'store_plan_set':
      return `Put ${who} on ${String(detail.plan)}${detail.fromPlan ? ` (was ${String(detail.fromPlan)})` : ''}, ${billingName(detail.billing, detail.trialDays)}`
    case 'billing_set':
      return `Set ${who}’s billing to ${billingName(detail.billing, detail.trialDays)}${detail.note ? `: ${String(detail.note)}` : ''}`
    case 'block_retired':
      return `Retired a ${blockWord(detail.kind)} block for every store${detail.reason ? `: ${String(detail.reason)}` : ''}`
    case 'block_restored':
      return `Put a ${blockWord(detail.kind)} block back in use`
    case 'block_fixed':
      return `Relabelled a ${blockWord(detail.kind)} block as ${blockWord(detail.family)}${detail.fromFamily ? ` (was ${blockWord(detail.fromFamily)})` : ''}`
    case 'sequence_card_saved':
      return `Changed the sequence card ${String(detail.name ?? who)}${detail.hidden === true ? ' and hid it' : ''}`
    case 'sequence_card_reset':
      return `Put the sequence card ${who.replaceAll('-', ' ')} back to its original`
    case 'sequence_cards_ordered':
      return 'Changed which sequence cards stand first on Campaigns'
    case 'flow_template_saved':
      return `${detail.new === true ? 'Added' : 'Changed'} the flow template ${String(detail.name ?? who)}${detail.hidden === true ? ' and hid it' : ''}`
    case 'flow_template_reset':
      return `Put the flow template ${String(detail.name ?? who)} back to its original`
    case 'flow_template_deleted':
      return `Deleted the flow template ${String(detail.name ?? who)}`
    case 'flow_templates_ordered':
      return 'Changed the order of the flow templates'
    case 'autopilot_prompt_saved':
      return `${detail.new === true ? 'Added' : 'Changed'} the Autopilot prompt ${String(detail.name ?? who)}${detail.off === true ? ' and switched it off' : ''}`
    case 'autopilot_prompt_reset':
      return `Put the Autopilot prompt ${String(detail.name ?? who)} back to its original`
    case 'autopilot_prompt_deleted':
      return `Deleted the Autopilot prompt ${String(detail.name ?? who)}`
    case 'claude_skill_uploaded':
      return 'Uploaded the design skill new clients download'
    case 'user_switched_on':
      return `Switched on the account ${who}`
    default:
      return `${action.replaceAll('_', ' ')}${target ? `: ${target}` : ''}`
  }
}

type DbError = { code?: string; message?: string }
const says = (e: DbError, text: string) => (e.message ?? '').startsWith(text)

/** A refused admin command in words. */
export function refusal(e: DbError): string {
  if (e.code === '42501') {
    if (says(e, 'You cannot change your own access'))
      return 'You cannot change your own access. Ask another super admin.'
    if (says(e, 'Super admin required'))
      return 'Only a super admin can do this.'
    if (says(e, 'You cannot add yourself'))
      return 'You cannot add yourself to a store. Ask another admin.'
    return 'You are not allowed to do this. Sign in again.'
  }
  if (e.code === 'PT409') {
    if (says(e, 'Not enough bought credits to remove'))
      return 'The store has fewer extra credits than that. Remove less.'
    if (says(e, 'Credits changed elsewhere') || says(e, 'Credit settings'))
      return 'The credits changed since you opened this page. Reload it and look again.'
    if (says(e, 'Already an admin')) return 'This person is already an admin.'
    if (says(e, 'Already invited'))
      return 'This person already has an open invite.'
    if (says(e, 'Already a member'))
      return 'This person is already on this store.'
    if (says(e, 'The last super admin must stay'))
      return 'There must always be one active super admin.'
    if (says(e, 'Store address taken'))
      return 'That store address is taken. Choose another.'
    if (says(e, 'Every store needs an active owner'))
      return 'Every store needs one active owner. Add another owner first.'
    if (says(e, 'Only owner of a store'))
      return 'This person is the only owner of a store. Add another owner there first.'
    if (says(e, 'Already on this plan'))
      return 'The store is already on this plan. To change only its billing, use Change billing status.'
    if (says(e, 'The default plan stays offered'))
      return 'The default plan is what stores without a plan use, so it cannot be retired.'
    if (says(e, 'Plan name taken'))
      return 'Another plan has this name. Choose another.'
    if (says(e, 'AI work running'))
      return 'AI work is running for this store. Try again in a few minutes.'
    if (says(e, 'Block already retired'))
      return 'This block is already retired. Reload the page.'
    if (says(e, 'Block already in use'))
      return 'This block is already in use. Reload the page.'
    if (says(e, 'Block labels unchanged'))
      return 'Nothing changed. Choose another section type.'
    if (says(e, 'Sequence card changed'))
      return 'This card changed since you opened it. Reload the page, then edit again.'
    if (says(e, 'Flow template changed'))
      return 'This template changed since you opened it. Reload the page, then edit again.'
    if (says(e, 'Autopilot prompt changed'))
      return 'This prompt changed since you opened it. Reload the page, then edit again.'
    if (says(e, 'Agent unavailable')) return 'This agent cannot be edited here.'
    if (says(e, 'Store unavailable'))
      return 'This store is paused or gone. Reopen it before you visit.'
    if (/unavailable$/.test(e.message ?? ''))
      return 'This is no longer here. Reload the page.'
    return 'This changed in another window. Reload the page and try again.'
  }
  if (e.code === '23514') return 'Check the details and try again.'
  return 'This could not be saved. Nothing was changed. Try again.'
}
