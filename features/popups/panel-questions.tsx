'use client'

import { ArrowDown, ArrowUp, ChevronDown, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { GrowingText } from './growing-text'
import { suggestedQuestions } from './brand-values'
import { questionLimits, type PopupContent } from './content'
import {
  isBlank,
  keepRows,
  keyOf,
  minOptions,
  newRow,
  openRows,
  rowProblem,
  settle,
  type QuestionRow
} from './question-rows'
import styles from './panel-words.module.css'

/** POP-EDIT-001: the questions a popup asks, each answer its own field. */
export function QuestionsEditor({
  popupId,
  brandName,
  content,
  change,
  readOnly,
  onAdded
}: {
  popupId: string
  brandName: string
  content: PopupContent
  change: (next: PopupContent) => void
  readOnly: boolean
  /** The first questions were just added. */
  onAdded?: () => void
}) {
  const [state, setState] = useState(() => openRows(popupId, content.questions))
  // Changed from outside (the chat, a reload): start from those.
  const key = keyOf(content.questions)
  if (state.key !== key) setState(openRows(popupId, content.questions))
  const { rows } = state
  // One question open at a time; at first the one that still needs something.
  // Chosen once: finishing it never folds it under the owner's hands.
  const [chosen, setChosen] = useState(
    () => rows.find((r) => rowProblem(r, rows))?.id
  )
  const open = rows.find((r) => r.id === chosen) ?? rows[0]
  const box = useRef<HTMLDivElement>(null)
  const [focus, setFocus] = useState<string | null>(null)
  useEffect(() => {
    if (!focus) return
    box.current
      ?.querySelector<HTMLElement>(`[data-row-field="${focus}"]`)
      ?.focus()
  }, [focus])

  const update = (next: QuestionRow[]) => {
    const settled = settle(next)
    const nextKey = keyOf(settled.questions)
    setState({ rows: settled.rows, key: nextKey })
    keepRows(popupId, nextKey, settled.rows)
    if (nextKey !== key) change({ ...content, questions: settled.questions })
  }
  const edit = (id: number, next: Partial<QuestionRow>) =>
    update(rows.map((r) => (r.id === id ? { ...r, ...next } : r)))
  const move = (from: number, to: number) => {
    const next = [...rows]
    next.splice(to, 0, ...next.splice(from, 1))
    setChosen(rows[from]!.id)
    update(next)
  }
  const addAnswer = (row: QuestionRow) => {
    edit(row.id, { options: [...row.options, ''] })
    setFocus(`${row.id}:${row.options.length}`)
  }

  if (!rows.length)
    return readOnly ? null : (
      <div data-popup-field="questions">
        <button
          type="button"
          className={styles.add}
          onClick={() => {
            update(suggestedQuestions(brandName).map((q) => newRow(q)))
            onAdded?.()
          }}
        >
          <Plus size={16} aria-hidden="true" />
          Add questions
        </button>
      </div>
    )
  return (
    <div ref={box} data-popup-field="questions" className={styles.questions}>
      <ol>
        {rows.map((row, i) => {
          const problem =
            isBlank(row) && !row.live ? null : rowProblem(row, rows)
          const n = i + 1
          const need = problem ? (
            <p
              id={`popup-need-${row.id}`}
              role="status"
              className={styles.need}
            >
              {problem}{' '}
              {row.live
                ? 'Shoppers see the last version until then.'
                : 'Not in the popup yet.'}
            </p>
          ) : null
          if (row !== open)
            return (
              <li key={row.id}>
                <button
                  type="button"
                  className={styles.folded}
                  aria-expanded={false}
                  aria-label={`Open question ${n}: ${row.text || 'new'}`}
                  onClick={() => {
                    setChosen(row.id)
                    setFocus(`${row.id}:text`)
                  }}
                >
                  <span>{row.text || 'New question'}</span>
                  <ChevronDown size={16} aria-hidden="true" />
                </button>
                {need}
              </li>
            )
          return (
            <li key={row.id}>
              <div className={styles.questionTop}>
                <label htmlFor={`popup-question-${row.id}`}>Question {n}</label>
                {readOnly ? null : (
                  <span>
                    {rows.length > 1 ? (
                      <>
                        <button
                          type="button"
                          aria-label={`Move question ${n} up`}
                          disabled={i === 0}
                          onClick={() => move(i, i - 1)}
                        >
                          <ArrowUp size={16} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Move question ${n} down`}
                          disabled={i === rows.length - 1}
                          onClick={() => move(i, i + 1)}
                        >
                          <ArrowDown size={16} aria-hidden="true" />
                        </button>
                      </>
                    ) : null}
                    <button
                      type="button"
                      aria-label={`Remove question ${n}`}
                      onClick={() =>
                        update(rows.filter((r) => r.id !== row.id))
                      }
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  </span>
                )}
              </div>
              <GrowingText
                id={`popup-question-${row.id}`}
                data-row-field={`${row.id}:text`}
                maxLength={questionLimits.text}
                value={row.text}
                disabled={readOnly}
                aria-describedby={problem ? `popup-need-${row.id}` : undefined}
                onText={(text) => edit(row.id, { text })}
                onFocus={() => setFocus(null)}
              />
              <ul
                className={styles.answers}
                aria-label={`Answers to question ${n}`}
              >
                {row.options.map((option, j) => (
                  <li key={j}>
                    <input
                      className={styles.input}
                      data-row-field={`${row.id}:${j}`}
                      aria-label={`Question ${n}, answer ${j + 1}`}
                      placeholder={`Answer ${j + 1}`}
                      maxLength={questionLimits.option}
                      value={option}
                      disabled={readOnly}
                      onChange={(e) =>
                        edit(row.id, {
                          options: row.options.map((o, k) =>
                            k === j ? e.target.value : o
                          )
                        })
                      }
                      onKeyDown={(e) => {
                        if (e.key !== 'Enter' || e.nativeEvent.isComposing)
                          return
                        e.preventDefault()
                        if (j + 1 < row.options.length)
                          setFocus(`${row.id}:${j + 1}`)
                        else if (
                          option.trim() &&
                          row.options.length < questionLimits.options
                        )
                          addAnswer(row)
                      }}
                      onFocus={() => setFocus(null)}
                    />
                    {!readOnly && row.options.length > minOptions ? (
                      <button
                        type="button"
                        aria-label={`Remove answer ${j + 1} of question ${n}`}
                        onClick={() =>
                          edit(row.id, {
                            options: row.options.filter((_, k) => k !== j)
                          })
                        }
                      >
                        <X size={16} aria-hidden="true" />
                      </button>
                    ) : null}
                  </li>
                ))}
                {!readOnly && row.options.length < questionLimits.options ? (
                  <li>
                    <button
                      type="button"
                      className={styles.add}
                      aria-label={`Add an answer to question ${n}`}
                      onClick={() => addAnswer(row)}
                    >
                      <Plus size={16} aria-hidden="true" />
                      Answer
                    </button>
                  </li>
                ) : null}
              </ul>
              {need}
            </li>
          )
        })}
      </ol>
      {!readOnly && rows.length < questionLimits.questions ? (
        <button
          type="button"
          className={styles.add}
          onClick={() => {
            const row = newRow()
            update([...rows, row])
            setChosen(row.id)
            setFocus(`${row.id}:text`)
          }}
        >
          <Plus size={16} aria-hidden="true" />
          Add a question
        </button>
      ) : null}
    </div>
  )
}
