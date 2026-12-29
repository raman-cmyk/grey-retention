'use client'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, type ReactNode } from 'react'
import { ActionButton } from '@/components/gros/action'
import { askFlowChange } from './actions'

/** The requests, with the newest one in view. */
export function ChangeLog({
  count,
  children
}: {
  count: number
  children: ReactNode
}) {
  const log = useRef<HTMLOListElement>(null)
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [count])
  return (
    <ol
      ref={log}
      aria-label="Changes"
      // Scrolls with the keyboard too.
      tabIndex={0}
      className="flex max-h-[420px] flex-col gap-[10px] overflow-y-auto"
    >
      {children}
    </ol>
  )
}

/** Reads the page again when the owner comes back from Claude. */
export function FreshOnReturn() {
  const router = useRouter()
  useEffect(() => {
    const back = () => {
      if (!document.hidden) router.refresh()
    }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [router])
  return null
}

/** FLOW-107: the owner's request about the open email, in their own words. */
export function ChangeForm({
  fields,
  ideas,
  example
}: {
  fields: Record<string, string>
  ideas: readonly string[]
  /** What the empty box shows. */
  example: string
}) {
  const words = useRef<HTMLTextAreaElement>(null)
  return (
    <ActionButton
      action={askFlowChange}
      label="Ask"
      size="row"
      fields={fields}
      clear="success"
    >
      {ideas.length ? (
        <div className="flex flex-wrap gap-[var(--space-2)]">
          {ideas.map((idea) => (
            <button
              key={idea}
              type="button"
              onClick={() => {
                if (!words.current) return
                const typed = words.current.value.trim()
                words.current.value = typed ? `${typed}\n${idea}` : idea
                words.current.focus()
              }}
              className="type-label min-h-11 rounded-[var(--radius-pill)] bg-[var(--mist)] px-4 font-semibold text-[var(--ink)]"
            >
              {idea}
            </button>
          ))}
        </div>
      ) : null}
      <textarea
        ref={words}
        name="words"
        required
        maxLength={500}
        rows={3}
        aria-label="Tell GROS what to change"
        placeholder={example}
        className="type-body w-full resize-y rounded-[var(--radius-md)] border border-[var(--forest)] bg-[var(--white)] px-4 py-3 text-[var(--ink)]"
      />
    </ActionButton>
  )
}
