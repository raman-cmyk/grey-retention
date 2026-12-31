'use client'

import { ArrowRight } from 'lucide-react'
import { useEffect, useId, useRef } from 'react'
import { GrowingText } from './growing-text'
import type { PanelProps } from './panel'
import { QuestionsEditor } from './panel-questions'
import { slotDefaults, type TextSlot } from './slots'
import { openingSlot } from './look'
import { visitorContent, visitorName } from './visitors'
import { pageWords, type PageWord, type WordsPage } from './words'
import type { ValueSource } from './content'
import styles from './panel-words.module.css'

/** POP-EDIT-001: the words of the page in view, top to bottom. */
export function WordsPanel(props: PanelProps) {
  const { content, change, setValue, source, readOnly, view, step } = props
  const compiled = view.template.compiled
  // Another page starts at its first field, not where the last one ended.
  const box = useRef<HTMLDivElement>(null)
  const was = useRef(step)
  useEffect(() => {
    if (was.current === step) return
    was.current = step
    const part = box.current?.closest('[role="tabpanel"]')
    if (part) part.scrollTop = 0
  }, [step])
  const field = (word: PageWord, more: { placeholder?: string } = {}) => (
    <WordField
      key={`${props.visitor ?? 'new'}:${word.slot}`}
      word={word}
      {...more}
      source={content.sources[word.slot]}
      sourceWords={source(word.slot)}
      readOnly={readOnly}
      onChange={(value) => setValue(word.slot, value)}
      onRestore={(value, from) => {
        const sources = { ...content.sources }
        if (from) sources[word.slot] = from
        else delete sources[word.slot]
        change({
          ...content,
          values: { ...content.values, [word.slot]: value },
          sources
        })
      }}
    />
  )

  // Another visitor gets the same popup with a headline of their own.
  if (props.visitor) {
    const seen = visitorContent(props.draft, props.visitor)
    const slot = openingSlot(seen)
    const page =
      props.steps.find(
        (s) => s.id !== 'teaser' && !['won', 'phone', 'success'].includes(s.id)
      )?.id ?? 'signup'
    const word = pageWords(compiled, seen, view.brandName, page).find(
      (w) => w.slot === slot
    )
    const written = visitorContent(
      { ...props.draft, visitors: undefined },
      props.visitor
    ).values[slot]
    return (
      <div ref={box} className={styles.words}>
        <h3>{visitorName(props.visitor)}</h3>
        {word ? (
          <div
            onFocus={() => {
              if (step !== page) props.goToStep(page)
            }}
          >
            {field(
              { ...word, value: content.values[slot] },
              { placeholder: written }
            )}
          </div>
        ) : null}
        <p className={styles.quiet}>
          Everything else is the same as for a new visitor.
        </p>
      </div>
    )
  }

  const words = pageWords(compiled, content, view.brandName, step)
  const questions = (
    <QuestionsEditor
      popupId={view.popup.id}
      brandName={view.brandName}
      content={content}
      change={change}
      readOnly={readOnly}
      onAdded={() => props.goToStep('ask')}
    />
  )
  const asking = content.questions.length > 0
  // The questions come right after the page's headline and text.
  const lead = words.filter((w) => ['heading', 'body'].includes(w.slot))
  const rest = words.filter((w) => !lead.includes(w))
  const next = props.steps[props.steps.findIndex((s) => s.id === step) + 1]
  return (
    <div ref={box} className={styles.words}>
      {step === 'ask' ? (
        <>
          {lead.map((w) => field(w))}
          {questions}
          {rest.map((w) => field(w))}
        </>
      ) : (
        words.map((w) => field(w))
      )}
      {fixedWords(step) ? (
        <p className={styles.quiet}>{fixedWords(step)}</p>
      ) : null}
      {!asking && (step === 'hook' || step === 'signup') ? questions : null}
      {next ? (
        <button
          type="button"
          className={styles.next}
          onClick={() => props.goToStep(next.id)}
        >
          Next: {next.label}
          <ArrowRight size={16} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}

/** Pages GROS writes from the offer. */
const fixedWords = (page: WordsPage) =>
  page === 'won'
    ? 'Your offer fills in the rest of this page.'
    : page === 'phone'
      ? 'Your offer fills in this page. The consent text is in Rules.'
      : null

/** Near the limit the field says how much room is left. */
const nearLimit = 10

function WordField({
  word,
  source,
  sourceWords,
  readOnly,
  placeholder,
  onChange,
  onRestore
}: {
  word: PageWord
  source: ValueSource | undefined
  sourceWords: string
  readOnly: boolean
  placeholder?: string
  onChange: (value: string) => void
  onRestore: (value: string, source: ValueSource | undefined) => void
}) {
  const id = useId()
  const { slot, value, limit } = word
  // What was here before he typed: a button never stays blank.
  const before = useRef({ value, source })
  const blank = word.required && !value.trim()
  const wrong = /[<>]/.test(value) && slot === 'heading'
  const problem = blank
    ? 'This cannot be empty.'
    : wrong && placeholder !== undefined
      ? 'Leave out < and >.'
      : null
  const shared = {
    id,
    value,
    placeholder,
    maxLength: limit,
    disabled: readOnly,
    'aria-describedby': `${id}-source`,
    'aria-invalid': problem ? (true as const) : undefined,
    onFocus: () => {
      before.current = { value, source }
    },
    onBlur: () => {
      if (blank) {
        const was = before.current
        onRestore(was.value.trim() ? was.value : slotDefaults[slot], was.source)
      } else if (/[\r\n]/.test(value))
        onChange(value.replace(/\s*[\r\n]+\s*/g, ' ').trim())
    }
  }
  return (
    <div className={styles.field} data-popup-field={slot satisfies TextSlot}>
      <div className={styles.label}>
        <label htmlFor={id}>{word.label}</label>
        {value.length > limit - nearLimit ? (
          <span aria-hidden="true">
            {value.length}/{limit}
          </span>
        ) : null}
      </div>
      {word.long ? (
        <GrowingText {...shared} onText={onChange} />
      ) : (
        <input
          {...shared}
          className={styles.input}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      <p id={`${id}-source`} className="sr-only">
        {sourceWords}
      </p>
      {problem ? (
        <p role="alert" className={styles.need}>
          {problem}
        </p>
      ) : word.shown ? (
        <p className={styles.quiet}>Shows as “{word.shown}”</p>
      ) : null}
    </div>
  )
}
