import { ExampleMessage } from './example-message'
import styles from './journey.module.css'
import type { TemplateMessage } from './template-library'
import modal from './templates-modal.module.css'

/** A template's messages in order, small, with their times. */
export function TemplateStrip({ messages }: { messages: TemplateMessage[] }) {
  return (
    <span
      aria-hidden
      className={modal.strip}
      data-many={messages.length > 3}
      data-most={messages.length > 4}
    >
      {messages.map((m, i) => (
        <span key={i} className={modal.stripOne}>
          <span className={styles.small} data-text={m.channel === 'text'}>
            <ExampleMessage message={m} />
          </span>
          <span className="type-caption whitespace-nowrap text-[var(--stone)]">
            {m.at}
          </span>
        </span>
      ))}
    </span>
  )
}
