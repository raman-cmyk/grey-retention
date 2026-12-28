import type { DisplayRules } from './content'

/**
 * POP-VISIT-302: who the popup shows to. Each visitor is one of three, as the
 * storefront embed judges it: a customer who is signed in, someone who came
 * back, else new. Whoever is left out never sees it. Leaving is no visitor
 * but a moment: whether the popup also opens when someone closes the page.
 */
export const audiences = [
  { key: 'new', name: 'New visitors' },
  { key: 'returning', name: 'Came back' },
  { key: 'bought', name: 'Bought before' }
] as const
export const audienceKeys = ['new', 'returning', 'bought', 'leaving'] as const
export type Audience = (typeof audienceKeys)[number]

type Rules = Pick<DisplayRules, 'hideFrom'>

export const shownTo = (rules: Rules, key: Audience) =>
  !rules.hideFrom?.includes(key)

/** Nobody left to show it to: it must not go live like this. */
export const shownToNobody = (rules: Rules) =>
  audiences.every((a) => !shownTo(rules, a.key))

/**
 * Is the moment of leaving his to choose? It is only known with a mouse, and
 * with his own delay the popup never opens before that.
 */
export const canChooseLeaving = (
  rules: Pick<DisplayRules, 'devices' | 'mode'>
) => rules.devices !== 'mobile' && rules.mode !== 'manual'

/** The rule with one of them switched; none hidden is the plain default. */
export function switchAudience(
  hideFrom: readonly Audience[] | undefined,
  key: Audience
): Audience[] | undefined {
  const hidden = audienceKeys.filter(
    (k) => (hideFrom?.includes(k) ?? false) !== (k === key)
  )
  return hidden.length ? hidden : undefined
}
