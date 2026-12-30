import type { Route } from 'next'
import type { BuiltFlow } from './built'
import { builtHref } from './message-link'
import { connectHref, flowHref, setupHref } from './parts'
import type { JourneyView } from './read'
import { isOwnKey, originalKey } from './template-library'
import { templates, type FlowTemplate } from './templates'

export type TemplateNext =
  | { do: 'build'; request: string }
  /** `have`: the store already has a flow that does this, in a few words. */
  | { do: 'open'; label: string; href: Route; have?: string }
  | { do: 'later' }
  /** GROS can make this one, but not here and now. */
  | { do: 'wait'; why: string }

/** The one thing an owner can do with a template right now. */
export function templateNext(
  template: FlowTemplate,
  {
    view,
    flows,
    buildOn,
    request
  }: {
    view: JourneyView
    flows: BuiltFlow[]
    /** GROS's own switch for building flows. */
    buildOn: boolean
    /** A fresh key for the owner's Build click; null for anyone else. */
    request: string | null
  }
): TemplateNext {
  const built = flows.find((f) => f.kind === template.kind)
  // A store has one flow of a kind: with texts or without (FLOW-115), and
  // from one template (FLOW-TEMPLATES-001).
  if (built) {
    const from = built.template ?? originalKey(built.kind, !!built.withTexts)
    if (from !== template.key && (isOwnKey(from) || isOwnKey(template.key)))
      return {
        do: 'open',
        label: 'Open your flow',
        href: builtHref(built.id),
        have: 'You have a flow like this'
      }
    return from === template.key
      ? {
          do: 'open',
          label: 'Open your flow',
          href: builtHref(built.id),
          have: 'You made this one'
        }
      : {
          do: 'wait',
          why: built.withTexts ? 'Built with texts' : 'Built with emails only'
        }
  }
  if (view.state === 'not_connected')
    return { do: 'open', label: 'Connect Klaviyo', href: connectHref }
  // The page itself says what is wrong and what to do.
  if (view.state !== 'ready') return { do: 'wait', why: 'Not available' }
  const slot = view.journey.stages
    .flatMap((s) => s.slots)
    .find((s) => s.key === template.slot)
  // The journey shows subscribers only for a store that has them.
  if (!slot) return { do: 'wait', why: 'For stores with subscriptions' }
  const theirs = slot.flows[0] ?? slot.beside[0]
  if (theirs)
    return {
      do: 'open',
      label: 'Open your flow',
      href: flowHref(theirs.id),
      have: 'You have this flow'
    }
  if (slot.state === 'missing')
    return {
      do: 'open',
      label: 'Connect',
      href: `${setupHref}?signal=${slot.signal}` as Route
    }
  if (!buildOn) return { do: 'later' }
  if (!request) return { do: 'wait', why: 'The owner can build it' }
  return view.journey.complete
    ? { do: 'build', request }
    : { do: 'wait', why: 'Some flows could not be read' }
}

/** The same for every template, by its key: what the window needs to know. */
export const allNext = (
  state: Parameters<typeof templateNext>[1],
  list: FlowTemplate[] = templates
) => Object.fromEntries(list.map((t) => [t.key, templateNext(t, state)]))
