'use client'

import { useState } from 'react'
import { buttonClasses } from '@/components/gros/button'
import { Modal } from '@/components/ui/modal'
import {
  copyStyles,
  exampleMoments,
  type CopyStyleKey,
  type ExampleMoment
} from './styles'
import styles from './style-window.module.css'

/**
 * COPY-STYLE-001: one writing style, opened. The same four emails in every
 * style, for one made-up shop, so what differs is only the writing. It says
 * what GROS will write, never what it will earn.
 */
export function StyleWindow({
  style: key,
  picked,
  onShow,
  onPick,
  onClose
}: {
  style: CopyStyleKey
  picked: string
  onShow: (key: CopyStyleKey) => void
  onPick: (key: CopyStyleKey) => void
  onClose: () => void
}) {
  // Kept while he goes to the next style, to compare the same email.
  const [moment, setMoment] = useState<ExampleMoment>('welcome')
  const index = copyStyles.findIndex((s) => s.key === key)
  const style = copyStyles[index]!
  const next = copyStyles[(index + 1) % copyStyles.length]!
  const email = style.examples[moment]
  return (
    <Modal
      open
      title={style.name}
      subtitle={style.about}
      cancelLabel="Close"
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            className={buttonClasses('quiet')}
            onClick={() => onShow(next.key)}
          >
            Next: {next.name}
          </button>
          <button
            type="button"
            className={buttonClasses('main')}
            onClick={() => onPick(style.key)}
          >
            {picked === style.key ? 'Keep this style' : 'Use this style'}
          </button>
        </>
      }
    >
      <div className={styles.window}>
        <fieldset className={styles.moments}>
          <legend className="sr-only">Example email</legend>
          {exampleMoments.map((m) => (
            <label key={m.key}>
              <input
                type="radio"
                name="moment"
                value={m.key}
                checked={moment === m.key}
                onChange={() => setMoment(m.key)}
              />
              {m.name}
            </label>
          ))}
        </fieldset>
        <div className={styles.columns}>
          <div>
            <article
              className={styles.email}
              aria-label={`${style.name} example`}
            >
              <p className={styles.subject}>
                <span>Subject</span> {email.subject}
              </p>
              <h3>{email.headline}</h3>
              {email.body.map((words) => (
                <p key={words}>{words}</p>
              ))}
              <span className={styles.button}>{email.button}</span>
            </article>
            <p className={styles.note}>
              A made-up blanket shop. Yours will be about your own products.
            </p>
          </div>
          <div className={styles.facts}>
            <dl>
              <div>
                <dt>Length</dt>
                <dd>{style.length}</dd>
              </div>
              <div>
                <dt>Humor</dt>
                <dd>{style.humor}</dd>
              </div>
              <div>
                <dt>Selling</dt>
                <dd>{style.selling}</dd>
              </div>
            </dl>
            <section>
              <h3>Good for</h3>
              <p>{style.fits}</p>
            </section>
            <section>
              <h3>Pick another if</h3>
              <p>{style.avoid}</p>
            </section>
            <section>
              <h3>GROS always</h3>
              <ul>
                {style.does.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ul>
            </section>
            <section>
              <h3>GROS never writes</h3>
              <ul>
                {style.never.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      </div>
    </Modal>
  )
}
