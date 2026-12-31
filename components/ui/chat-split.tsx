import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import styles from './chat-split.module.css'

/**
 * CHAT-ROOM-001: a chat that can open something big. Without a panel the chat
 * is centred with room to read. With one, the panel is large on the left and
 * the chat a phone-width column on the right. The chat stays mounted when the
 * panel comes or goes, so nothing he typed is lost.
 *
 * It fills its parent, so the parent needs a height (or a flex column). The
 * chat must scroll its own messages and keep its ChatBar outside of them.
 */
export function ChatSplit({
  chat,
  panel,
  panelLabel,
  wide = false,
  className
}: {
  chat: ReactNode
  /** Something big, or nothing. */
  panel?: ReactNode
  /** Accessible name of the panel. */
  panelLabel: string
  /** Without a panel the chat takes the whole width. */
  wide?: boolean
  className?: string
}) {
  return (
    <div className={cn(styles.room, className)}>
      <div
        className={styles.split}
        data-panel={panel ? '' : undefined}
        data-wide={wide ? '' : undefined}
      >
        {panel ? (
          <section
            key="panel"
            aria-label={panelLabel}
            // Scrolls with the keyboard too.
            tabIndex={0}
            className={styles.panel}
          >
            {panel}
          </section>
        ) : null}
        <div key="chat" className={styles.chat}>
          {chat}
        </div>
      </div>
    </div>
  )
}
