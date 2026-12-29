import { render } from '@testing-library/react'
import { useSyncExternalStore, type ComponentProps } from 'react'
import { FlowsScreen } from './flows-screen'
import { liveFlows } from './live'
import type { JourneyRead } from './read'

/** For tests only: the address as the browser has it, as Next reads it. */
const listeners = new Set<() => void>()
for (const name of ['pushState', 'replaceState'] as const) {
  const real = window.history[name].bind(window.history)
  window.history[name] = (...given) => {
    real(...given)
    listeners.forEach((tell) => tell())
  }
}
const listen = (tell: () => void) => {
  listeners.add(tell)
  return () => void listeners.delete(tell)
}
export const useAddressParams = () =>
  new URLSearchParams(
    useSyncExternalStore(
      listen,
      () => window.location.search,
      () => ''
    )
  )
export const goTo = (address = '') =>
  window.history.replaceState(null, '', `/journey${address}`)

type Props = ComponentProps<typeof FlowsScreen>
/** Flows with this journey, without numbers unless `over` gives them. */
export const flowsOf = (journey: JourneyRead, over: Partial<Props> = {}) => (
  <FlowsScreen
    journey={journey}
    live={liveFlows(journey, null)}
    range={30}
    currency={null}
    {...over}
  />
)
export const showFlows = (...given: Parameters<typeof flowsOf>) =>
  render(flowsOf(...given))
