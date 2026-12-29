'use client'
import { ArrowUp, X } from 'lucide-react'
import {
  startTransition,
  useEffect,
  useRef,
  useState,
  useTransition,
  type ReactNode
} from 'react'
import { RuleOfferCard } from '@/features/brand-rules/offer-card'
import type { RuleOffer } from '@/features/brand-rules/words'
import { useHydrated } from '@/components/ui/use-hydrated'
import { cn } from '@/lib/utils'
import { askFlowChange } from './actions'
import { fromGros, fromOwner } from './bubbles'
import styles from './journey.module.css'

type Turn = {
  who: 'owner' | 'gros'
  words: string
  after: number
  /** BRAND-RULES-001: a rule to offer; without words, only its card. */
  rule?: RuleOffer
}
/**
 * What was said that changed nothing (questions, answers), for as long as
 * the page is open: the owner can look at another email and come back.
 * Only written after a click, so never on the server.
 */
export const said = new Map<string, Turn[]>()

/**
 * FLOW-119: one conversation with GROS about a flow. `items` are the
 * changes the store keeps; what was only said stands between them.
 */
export function FlowChat({
  intro,
  items,
  foot,
  stop,
  ideas,
  fields,
  ask = askFlowChange,
  part = null
}: {
  intro: ReactNode
  items: { id: string; node: ReactNode }[]
  /** After the last thing said: the way to Claude. */
  foot: ReactNode
  /** Why the owner cannot ask now; null: they can. */
  stop: string | null
  ideas: readonly string[]
  fields: { flow: string; email: string } & Record<string, string>
  /** What answers: a flow GROS built, or one that is in Klaviyo. */
  ask?: typeof askFlowChange
  /** The piece of the email the owner clicked: the words are about it. */
  part?: { words: string; clear: () => void } | null
}) {
  const key = `${fields.flow}:${fields.email}`
  const [turns, setTurns] = useState<Turn[]>(() => said.get(key) ?? [])
  const [words, setWords] = useState('')
  const [asked, setAsked] = useState('')
  const [pending, start] = useTransition()
  const hydrated = useHydrated()
  const box = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [items.length, turns, pending])

  // Kept first: the answer can come after the owner opened another email.
  const say = (after: number, ...added: Omit<Turn, 'after'>[]) => {
    const all = [
      ...(said.get(key) ?? []),
      ...added.map((t) => ({ ...t, after }))
    ].slice(-40)
    said.set(key, all)
    setTurns(all)
  }
  const send = () => {
    const sent = words.trim()
    if (!sent || pending || !hydrated) return
    setAsked(sent)
    setWords('')
    const form = new FormData()
    for (const [name, value] of Object.entries(fields)) form.set(name, value)
    form.set('words', sent)
    if (part) form.set('part', part.words)
    form.set(
      'turns',
      JSON.stringify(
        turns
          .filter((t) => t.words)
          .slice(-8)
          .map(({ who, words }) => ({ who, words }))
      )
    )
    start(async () => {
      let answer: Awaited<ReturnType<typeof askFlowChange>>
      try {
        answer = await ask({}, form)
      } catch {
        answer = { error: 'GROS could not be reached. Try again.' }
      }
      // With the end of `pending`, so the question never shows twice.
      startTransition(() => {
        if (!answer.error) part?.clear()
        if (answer.error) {
          // The owner's words go back in the box, to fix or to send again.
          setWords((typed) => typed || sent)
          say(items.length, { who: 'gros', words: answer.error })
        } else if (answer.reply)
          say(
            items.length,
            { who: 'owner', words: sent },
            { who: 'gros', words: answer.reply, rule: answer.rule }
          )
        else if (answer.note || answer.rule)
          // After the change it is about, which the page shows by now.
          say(items.length + 1, {
            who: 'gros',
            words: answer.note ?? '',
            rule: answer.rule
          })
      })
    })
  }
  const between = (at: number, last: boolean) =>
    turns
      .filter((t) => (last ? t.after >= at : t.after === at))
      .flatMap((t, i) => [
        t.words ? (
          <li
            key={`${at}-${i}`}
            className={cn(
              t.who === 'gros' ? fromGros : fromOwner,
              'whitespace-pre-wrap'
            )}
          >
            <span className="sr-only">
              {t.who === 'gros' ? 'GROS' : 'You'}:{' '}
            </span>
            {t.words}
          </li>
        ) : null,
        t.rule ? (
          <li key={`${at}-${i}-rule`}>
            <RuleOfferCard offer={t.rule} />
          </li>
        ) : null
      ])
  return (
    <>
      <div
        ref={log}
        role="log"
        aria-label="Conversation"
        // Scrolls with the keyboard too.
        tabIndex={0}
        className={styles.chatLog}
      >
        <ol aria-label="Messages" className="flex flex-col gap-[10px]">
          <li className={fromGros}>{intro}</li>
          {between(0, !items.length)}
          {items.flatMap(({ id, node }, i) => [
            <li key={id} className="flex flex-col gap-[10px]">
              {node}
            </li>,
            ...between(i + 1, i === items.length - 1)
          ])}
          {pending ? (
            <>
              <li className={fromOwner}>{asked}</li>
              <li className={cn(fromGros, 'text-[var(--stone)]')}>
                GROS is reading this…
              </li>
            </>
          ) : null}
          {stop ? <li className={fromGros}>{stop}</li> : null}
        </ol>
        {foot}
      </div>
      {stop ? null : (
        <div className={styles.chatFoot}>
          {ideas.length && !turns.length && !pending ? (
            <div className="flex flex-wrap gap-[var(--space-2)]">
              {ideas.map((idea) => (
                <button
                  key={idea}
                  type="button"
                  onClick={() => {
                    setWords((typed) =>
                      typed.trim() ? `${typed.trim()}\n${idea}` : idea
                    )
                    box.current?.focus()
                  }}
                  className="type-label min-h-9 rounded-[var(--radius-pill)] bg-[var(--mist)] px-3 text-[var(--ink)] hover:bg-[var(--lime-soft)]"
                >
                  {idea}
                </button>
              ))}
            </div>
          ) : null}
          {part ? (
            <p className={styles.part}>
              <span className="type-label min-w-0 truncate">{part.words}</span>
              <button
                type="button"
                onClick={part.clear}
                aria-label="Not about this part"
              >
                <X aria-hidden size={16} />
              </button>
            </p>
          ) : null}
          <form
            className={styles.composer}
            onSubmit={(event) => {
              event.preventDefault()
              send()
            }}
          >
            <textarea
              ref={box}
              name="words"
              rows={1}
              maxLength={500}
              aria-label="Message GROS"
              placeholder="Ask or change anything"
              value={words}
              onChange={(event) => setWords(event.target.value)}
              onKeyDown={(event) => {
                if (
                  event.key !== 'Enter' ||
                  event.shiftKey ||
                  event.nativeEvent.isComposing
                )
                  return
                event.preventDefault()
                send()
              }}
              className="type-body text-[var(--ink)] placeholder:text-[var(--stone)]"
            />
            <button
              type="submit"
              aria-label="Send"
              disabled={!hydrated || pending || !words.trim()}
            >
              <ArrowUp aria-hidden size={20} strokeWidth={2.25} />
            </button>
          </form>
        </div>
      )}
    </>
  )
}
