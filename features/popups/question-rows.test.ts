import { describe, expect, it } from 'vitest'
import { parseQuestions, questionLimits, type Question } from './content'
import {
  keepRows,
  keyOf,
  newRow,
  openRows,
  rowProblem,
  settle
} from './question-rows'

const who: Question = { text: 'Who is it for?', options: ['Me', 'A gift'] }
const what: Question = { text: 'What do you like?', options: ['Tea', 'Coffee'] }

describe('writing questions', () => {
  it('keeps a half-written one out of the popup, and says what it needs', () => {
    const row = { ...newRow(), text: 'How often', options: ['Daily', ' '] }
    expect(rowProblem(row, [row])).toBe('Add two answers.')
    const settled = settle([newRow(who), row])
    expect(settled.questions).toEqual([who])
    expect(settled.rows).toHaveLength(2)
  })

  it('keeps the last good version while one is rewritten', () => {
    const row = { ...newRow(who), text: '' }
    expect(settle([row]).questions).toEqual([who])
  })

  it('never repeats a question or an answer', () => {
    const a = newRow(who)
    const b = { ...newRow(what), text: ' who is it FOR? ' }
    expect(rowProblem(b, [a, b])).toBe('You already ask this.')
    expect(rowProblem({ ...a, options: ['Me', 'Me ', 'A gift'] }, [a])).toBe(
      'Two answers are the same.'
    )
  })

  it('only gives the popup questions that can be saved', () => {
    const rows = [
      { ...newRow(who), options: ['Me ', '', 'A gift'] },
      { ...newRow(what), text: 'What?' },
      newRow()
    ]
    const { questions } = settle(rows)
    expect(parseQuestions(questions)).toEqual({ questions, problems: [] })
    expect(questions).toHaveLength(2)
    expect(
      settle(
        Array.from({ length: questionLimits.questions + 2 }, (_, i) =>
          newRow({ ...who, text: `Question ${i}` })
        )
      ).questions
    ).toHaveLength(questionLimits.questions)
  })

  it('brings a half-written one back, unless the questions changed since', () => {
    const rows = [newRow(who), { ...newRow(), text: 'How often' }]
    keepRows('p1', keyOf([who]), rows)
    expect(openRows('p1', [who]).rows).toEqual(rows)
    expect(openRows('p2', [who]).rows).toHaveLength(1)
    expect(openRows('p1', [what]).rows).toHaveLength(1)
    keepRows('p1', keyOf([who]), [newRow(who)])
    expect(openRows('p1', [who]).rows).toHaveLength(1)
  })
})
