import { useCallback, useEffect, useState } from 'react'
import type { WinningIdeas } from '@/features/winning-ideas/contract'
import { setupCall } from './setup-client'

const failed: WinningIdeas = {
  state: 'unavailable',
  why: 'failed',
  ideas: []
}
/** Another open page may be making them: asked again this often. */
const waitMs = 5_000
const mostAsks = 30

/**
 * WIN-IDEAS-001: the winning ideas of a month; null while GROS makes them.
 * Call it where Plan my month opens, so they are ready when he looks.
 */
export function useWinningIdeas(month: string, on: boolean) {
  const [read, setRead] = useState<{ month: string; now: WinningIdeas }>()
  const [asked, setAsked] = useState(0)
  useEffect(() => {
    if (!on) return
    let current = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const ask = async (left: number) => {
      const now = await setupCall<WinningIdeas>({
        op: 'winningIdeas',
        month
      }).catch(() => failed)
      if (!current) return
      if (now.state === 'waiting' && left > 0)
        timer = setTimeout(() => void ask(left - 1), waitMs)
      else setRead({ month, now: now.state === 'waiting' ? failed : now })
    }
    void ask(mostAsks)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [month, on, asked])
  const again = useCallback(() => {
    setRead(undefined)
    setAsked((n) => n + 1)
  }, [])
  return { now: read?.month === month ? read.now : null, again }
}
