import type { BuiltFlow } from './built'
import type { SlotKey, SlotView, StageKey } from './map'
import { crossSellMissing, maybeHave, type CrossSell } from './missing'
import type { JourneyRead } from './read'
import { recipes } from './recipes'
import { templateFor, templates, type FlowTemplate } from './templates'

/**
 * FLOW-ONE-001: which kinds of flow each group of customers should have, and
 * where the store's own stand. Pure.
 */

/** A kind of flow in a word or two, for its small tile. */
const shortNames: Record<SlotKey, string> = {
  welcome: 'Welcome',
  firstProduct: 'First product',
  checkout: 'Left checkout',
  cart: 'Left a cart',
  viewed: 'Browsed',
  active: 'Visited',
  backInStock: 'Back in stock',
  order: 'Thank you',
  shipped: 'On its way',
  delivered: 'Delivered',
  checkIn: 'Review',
  again: 'Next order',
  second: 'Thank you',
  best: 'Thank you',
  subStarted: 'Welcome',
  subCheckIn: 'Check in',
  subUpcoming: 'Box ships soon',
  subSkipped: 'Skipped a box',
  subFailed: 'Card failed',
  subCancelled: 'Cancelled',
  winBack: 'Win back',
  lost: 'Last try'
}

export type FlowType = {
  key: SlotKey | 'crossSell'
  /** In a word or two; `full` says it whole. */
  name: string
  full: string
  /**
   * `live`: one is on. `draft`: there is one, but it is not on. `shared`:
   * another flow of the store starts the same way and does its job. `build`
   * and `connect`: it is missing. `unread`: not every flow was read, so
   * GROS cannot say.
   */
  state: 'live' | 'draft' | 'shared' | 'build' | 'connect' | 'unread'
  /** Its rows in the list of flows, on or not. */
  flows: string[]
  /** The list they are in. */
  list: 'live' | 'draft'
  /** What GROS would make here. */
  template: string | null
  /** The event Klaviyo does not get. */
  signal: string | null
  /** What the owner should know before building it. */
  note: string | null
}
export type FlowGroup = {
  key: StageKey
  types: FlowType[]
  built: number
  /** The kinds it should have: every one but the cross-sell idea. */
  all: number
}

const missingStates: FlowType['state'][] = ['build', 'connect', 'unread']
export const isMissing = (type: Pick<FlowType, 'state'>) =>
  missingStates.includes(type.state)

/** A built flow's row: Klaviyo's own once it is there, else the one in GROS. */
export const builtRow = (
  flow: BuiltFlow,
  known: ReadonlyMap<string, unknown>
) =>
  flow.save?.klaviyoFlow && known.has(flow.save.klaviyoFlow)
    ? flow.save.klaviyoFlow
    : flow.id

/** Every flow Klaviyo gave, by its id, and whether it is on. */
export const knownFlows = (
  journey: Pick<JourneyRead, 'stages' | 'other' | 'unread'>
) =>
  new Map(
    [
      ...journey.stages.flatMap((s) => s.slots.flatMap((slot) => slot.flows)),
      ...journey.other,
      ...journey.unread
    ].map((f) => [f.id, f.status])
  )

export function flowGroups(
  journey: JourneyRead,
  built: BuiltFlow[],
  crossSell: CrossSell | null = null,
  /** The library this store sees (FLOW-TEMPLATES-001). */
  library: FlowTemplate[] = templates
): FlowGroup[] {
  const known = knownFlows(journey)
  const pair =
    crossSell && crossSellMissing(journey, crossSell)
      ? `Bought ${crossSell.bought}: show ${crossSell.show} to new buyers`
      : null
  const typeOf = (slot: SlotView): FlowType => {
    const mine = built.filter((f) => recipes[f.kind].slot === slot.key)
    const flows = [
      ...new Set([
        ...slot.flows.map((f) => f.id),
        ...mine.map((f) => builtRow(f, known))
      ])
    ]
    // Klaviyo may have a flow GROS built in another place, or unread.
    const on = flows.some((id) => known.get(id) === 'live')
    const [beside] = slot.beside
    const type = {
      key: slot.key,
      name: shortNames[slot.key],
      full: slot.name,
      flows: [] as string[],
      list: 'live' as const,
      template: templateFor(slot.key, library)?.key ?? null,
      signal: null,
      note: null
    }
    if (on) return { ...type, state: 'live', flows }
    if (flows.length) return { ...type, state: 'draft', list: 'draft', flows }
    if (beside)
      return {
        ...type,
        state: 'shared',
        flows: [beside.id],
        list: beside.status === 'live' ? 'live' : 'draft'
      }
    // An event that never came is known also when a flow could not be read.
    if (slot.state === 'missing')
      return { ...type, state: 'connect', signal: slot.signal }
    if (!journey.complete) return { ...type, state: 'unread' }
    return {
      ...type,
      state: 'build',
      note:
        slot.key === 'again' && pair
          ? pair
          : slot.state === 'quiet'
            ? 'Klaviyo has not seen the event that starts this lately'
            : maybeHave(slot.key, journey.other)
    }
  }
  return journey.stages.map((stage) => {
    const types = stage.slots.map(typeOf)
    const again = types.find((t) => t.key === 'again')
    return {
      key: stage.key,
      built: types.filter((t) => !isMissing(t)).length,
      all: types.length,
      types:
        pair && again && again.state !== 'build'
          ? [
              ...types,
              {
                key: 'crossSell',
                name: 'Cross-sell',
                full: 'Cross-sell',
                state: 'build',
                flows: [],
                list: 'live',
                template: again.template,
                signal: null,
                note: pair
              }
            ]
          : types
    }
  })
}

/** What the window of a template says before its flow is built. */
export const templateNotes = (...given: Parameters<typeof flowGroups>) =>
  Object.fromEntries(
    flowGroups(...given).flatMap((g) =>
      g.types.flatMap((t) => {
        const slot = t.key === 'crossSell' ? 'again' : t.key
        // With texts or without: both would make the same flow.
        return t.note
          ? (given[3] ?? templates)
              .filter((one) => one.slot === slot)
              .map((one) => [one.key, t.note])
          : []
      })
    )
  ) as Record<string, string>
