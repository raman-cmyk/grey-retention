'use client'

import { useEffect } from 'react'
import { lastStageCookie } from './people'

/**
 * Coming back to Flows, from a flow, a build or the menu, opens the group the
 * owner left from. The page reads this when its address names no group.
 */
export function RememberStage({ stage }: { stage: string }) {
  useEffect(() => {
    document.cookie = `${lastStageCookie}=${encodeURIComponent(stage)}; path=/journey; samesite=lax`
  }, [stage])
  return null
}
