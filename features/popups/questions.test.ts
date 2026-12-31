import { describe, expect, it } from 'vitest'
import { suggestedQuestions } from './brand-values'
import { parseContent, parseQuestions, questionLimits } from './content'

/**
 * POP-001 first-party data: the owner's questions are cleaned before they
 * are saved or rendered, so a popup never shows an empty question or a
 * one-answer choice.
 */
describe('parseQuestions', () => {
  it('keeps clean questions with distinct answers, in order', () => {
    const { questions, problems } = parseQuestions([
      { text: ' Who is it for? ', options: ['Me', 'A gift', 'Me'] },
      { text: 'How did you find us?', options: ['Search', 'A friend'] }
    ])
    expect(problems).toEqual([])
    expect(questions).toEqual([
      { text: 'Who is it for?', options: ['Me', 'A gift'] },
      { text: 'How did you find us?', options: ['Search', 'A friend'] }
    ])
  })

  it('drops what is unusable and says why', () => {
    const { questions, problems } = parseQuestions([
      { text: 'Fine', options: ['A', 'B'] },
      { text: '', options: ['A', 'B'] },
      { text: 'One answer only', options: ['A', 'A'] },
      {
        text: 'Too many',
        options: Array.from({ length: 13 }, (_, i) => String(i + 1))
      }
    ])
    expect(questions).toEqual([{ text: 'Fine', options: ['A', 'B'] }])
    expect(problems).toHaveLength(3)
    expect(problems.every((p) => p.field === 'questions')).toBe(true)
    expect(
      parseQuestions([
        { text: 'x'.repeat(81), options: ['A', 'B'] },
        'nonsense',
        { text: 'Fine', options: ['A', 'B'] },
        { text: 'fine', options: ['C', 'D'] }
      ]).questions
    ).toEqual([{ text: 'Fine', options: ['A', 'B'] }])
  })

  it('asks at most four questions', () => {
    const many = Array.from({ length: 6 }, (_, i) => ({
      text: `Question ${i}`,
      options: ['A', 'B']
    }))
    expect(parseQuestions(many).questions).toHaveLength(
      questionLimits.questions
    )
    expect(parseQuestions(undefined).questions).toEqual([])
  })

  it('is part of the content, and empty by default', () => {
    expect(parseContent({}).content.questions).toEqual([])
    expect(
      parseContent({
        questions: [{ text: 'Who is it for?', options: ['Me', 'Them'] }]
      }).content.questions
    ).toHaveLength(1)
  })
})

describe('the suggested questions', () => {
  it('are three clean, brand-named questions within the limits', () => {
    const qs = suggestedQuestions('Maison Grey')
    expect(qs).toHaveLength(3)
    expect(parseQuestions(qs).questions).toEqual(qs)
    expect(qs[1]!.text).toContain('Maison Grey')
    expect(suggestedQuestions('')[2]!.text).toBe('How did you find us?')
  })
})
