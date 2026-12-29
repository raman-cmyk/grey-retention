'use client'
import {
  createContext,
  use,
  useMemo,
  useState,
  type ComponentProps,
  type ReactNode
} from 'react'
import { EmailFrame } from '../email-frame'
import { FlowChat } from '../flow-chat'
import styles from '../journey.module.css'
import { askLiveFlow } from './actions'
import { PhoneSend, type PhoneFields } from './phone-send'

const Part = createContext<{
  words: string | null
  pick: (words: string | null) => void
}>({ words: null, pick: () => {} })

/** The piece of the email the owner clicked, for the chat beside it. */
export function PartOfEmail({ children }: { children: ReactNode }) {
  const [words, pick] = useState<string | null>(null)
  const value = useMemo(() => ({ words, pick }), [words])
  return <Part value={value}>{children}</Part>
}

export function LiveFlowChat(
  props: Omit<ComponentProps<typeof FlowChat>, 'ask' | 'part'>
) {
  const { words, pick } = use(Part)
  return (
    <FlowChat
      {...props}
      ask={askLiveFlow}
      part={words ? { words, clear: () => pick(null) } : null}
    />
  )
}

/** What the owner means with a click: the words there, or the picture. */
export function partAt(target: Element): string | null {
  const picture = target.closest('img')
  if (picture)
    return `Picture: ${picture.getAttribute('alt')?.trim() || 'no description'}`.slice(
      0,
      300
    )
  for (let el: Element | null = target; el; el = el.parentElement) {
    const words = el.textContent?.replace(/\s+/g, ' ').trim()
    // A click beside the words means nothing in particular.
    if (words) return words.length <= 300 ? words : null
  }
  return null
}

/** The open email: what is live now, and what the draft makes of it. */
export function EmailStage({
  title,
  head,
  live,
  next,
  phone
}: {
  title: string
  head: ReactNode
  live: string
  /** Null: nothing about its design has changed. */
  next: string | null
  phone: { fields: PhoneFields; inbox: string }
}) {
  const [old, setOld] = useState(false)
  const { pick } = use(Part)
  const showOld = old && next !== null
  return (
    <>
      <div className={styles.messageHead}>
        <div className="min-w-0">{head}</div>
        <div className={styles.headSide}>
          {next !== null ? (
            <div role="group" aria-label="Version" className={styles.versions}>
              {(
                [
                  ['Live now', true],
                  ['New', false]
                ] as const
              ).map(([label, it]) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={showOld === it}
                  onClick={() => setOld(it)}
                  className="type-label font-semibold"
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
          <PhoneSend
            {...phone}
            version={showOld || next === null ? 'live' : 'new'}
            note={
              next === null
                ? null
                : showOld
                  ? 'This is the version that is live now.'
                  : 'This is the new version.'
            }
          />
        </div>
      </div>
      <div className={styles.stageFill}>
        <EmailFrame
          title={showOld ? `${title}, live now` : title}
          html={showOld || next === null ? live : next}
          onPick={(target) => {
            const part = partAt(target)
            if (part) pick(part)
          }}
        />
      </div>
    </>
  )
}
