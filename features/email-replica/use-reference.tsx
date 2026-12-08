'use client'
import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { Route } from 'next'
import { NavigationLink } from '@/components/gros/navigation-link'
import { buttonClasses } from '@/components/gros/button'
import { askAssistant } from '@/features/gros/agent-action'
import { replicaQuestion } from './question'

/** A deliberate click starts the durable build. Prefetching, reloads and
 * opening the fallback page never create billable work automatically. */
export function UseReferenceDesign({ id, href }: { id: string; href: Route }) {
  const router = useRouter()
  const request = useRef<string | null>(null)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  return (
    <span className="inline-flex flex-col items-start gap-2">
      <NavigationLink
        href={href}
        className={buttonClasses('main', 'row')}
        aria-busy={busy}
        aria-disabled={busy}
        onClick={async (event) => {
          if (
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey ||
            event.button !== 0
          )
            return
          event.preventDefault()
          if (busy) return
          setBusy(true)
          setError('')
          request.current ??= crypto.randomUUID()
          try {
            const result = await askAssistant({
              chat: null,
              campaign: null,
              request: request.current,
              question: replicaQuestion(id)
            })
            if ('error' in result) {
              setError(result.error)
              setBusy(false)
            } else router.push(`/gros?chat=${result.chat}` as Route)
          } catch {
            setError(
              'The build request could not be saved. Click again to retry.'
            )
            setBusy(false)
          }
        }}
      >
        Use this design
      </NavigationLink>
      {busy ? (
        <span role="status" className="text-sm">
          Starting your brand replica…
        </span>
      ) : null}
      {error ? (
        <span role="alert" className="text-sm text-[var(--signal-ink)]">
          {error}
        </span>
      ) : null}
    </span>
  )
}
