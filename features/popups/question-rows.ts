import { questionLimits, type Question } from './content'

/**
 * POP-EDIT-001: questions while the owner writes them. A half-written one
 * never reaches the popup (it could not be saved or shown), and is never
 * dropped either: its row stays, and the popup keeps its last good version.
 */
export type QuestionRow = {
  id: number
  text: string
  options: string[]
  /** What the popup has for this row now. */
  live: Question | null
}
let made = 0
export const newRow = (q?: Question): QuestionRow => ({
  id: ++made,
  text: q?.text ?? '',
  options: q ? [...q.options] : ['', ''],
  live: q ?? null
})

export const minQuestion = 3
export const minOptions = 2

/** What the row still needs, or null when it is ready. */
export function rowProblem(
  row: QuestionRow,
  others: readonly QuestionRow[]
): string | null {
  const text = row.text.trim()
  if (text.length < minQuestion) return 'Write the question.'
  if (
    others.some(
      (o) =>
        o.id !== row.id && o.text.trim().toLowerCase() === text.toLowerCase()
    )
  )
    return 'You already ask this.'
  const options = row.options.map((o) => o.trim()).filter(Boolean)
  if (new Set(options).size < options.length) return 'Two answers are the same.'
  if (options.length < minOptions) return 'Add two answers.'
  return null
}

export const isBlank = (row: QuestionRow) =>
  !row.text.trim() && row.options.every((o) => !o.trim())

/** The rows with what the popup may show, and those questions. */
export function settle(rows: readonly QuestionRow[]): {
  rows: QuestionRow[]
  questions: Question[]
} {
  const next = rows.map((row) =>
    rowProblem(row, rows)
      ? row
      : {
          ...row,
          live: {
            text: row.text.trim(),
            options: row.options.map((o) => o.trim()).filter(Boolean)
          }
        }
  )
  // The last good version of one row may repeat another's new words.
  const seen = new Set<string>()
  const questions = next.flatMap((row) => {
    const key = row.live?.text.toLowerCase()
    if (!row.live || !key || seen.has(key)) return []
    seen.add(key)
    return [row.live]
  })
  return {
    rows: next,
    questions: questions.slice(0, questionLimits.questions)
  }
}

export const keyOf = (questions: readonly Question[]) =>
  JSON.stringify(questions)

/**
 * Unfinished rows of a popup while another part of the editor is open. They
 * come back only while its questions are still the ones they were written
 * beside.
 */
const kept = new Map<string, { key: string; rows: QuestionRow[] }>()
export function keepRows(
  popupId: string,
  key: string,
  rows: readonly QuestionRow[]
) {
  if (rows.some((row) => rowProblem(row, rows) && !isBlank(row)))
    kept.set(popupId, { key, rows: rows.filter((r) => r.live || !isBlank(r)) })
  else kept.delete(popupId)
}
export function openRows(popupId: string, questions: readonly Question[]) {
  const key = keyOf(questions)
  const was = kept.get(popupId)
  return {
    key,
    rows:
      was?.key === key
        ? was.rows
        : questions.map((q, i) => ({ ...newRow(q), id: -(i + 1) }))
  }
}
