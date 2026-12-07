'use client'

import { Button } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import { suggestedQuestions } from './brand-values'
import { questionLimits, type Question } from './content'
import { Select, TextArea } from './controls'
import type { PopupEditorView } from './page-model'
import { slotLabels } from './slots'
import { SourcedField, type EditorSectionProps } from './ui-field'

/**
 * POP-001: the owner's Questions card (up to four one-tap questions before
 * the sign-up) and Sign-ups card (the Klaviyo list, consent wording,
 * privacy link and the optional phone number).
 */

export function QuestionsSection(
  props: EditorSectionProps & { brandName: string }
) {
  const { content, change, readOnly, brandName } = props
  const setQuestions = (questions: Question[]) =>
    change({ ...content, questions })
  const editQuestion = (i: number, next: Partial<Question>) =>
    setQuestions(
      content.questions.map((q, j) => (j === i ? { ...q, ...next } : q))
    )
  const splitOptions = (text: string) =>
    text
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean)
      .slice(0, questionLimits.options)
  return (
    <Card>
      <div className="flex flex-col gap-[var(--space-1)]">
        <h2 className="type-heading">Questions</h2>
        <p className="type-body text-[var(--stone)]">
          Up to {questionLimits.questions} one-tap questions before the sign-up.
          Each answer reaches Klaviyo as a profile property named after the
          question. Leave empty for a plain sign-up.
        </p>
      </div>
      {content.questions.length === 0 ? (
        <div className="mt-[var(--space-4)] flex flex-wrap gap-[var(--space-2)]">
          {!readOnly ? (
            <>
              <Button
                label="Use the suggested questions"
                kind="outline"
                size="row"
                onClick={() => setQuestions(suggestedQuestions(brandName))}
              />
              <Button
                label="Write my own question"
                kind="quiet"
                onClick={() => setQuestions([{ text: '', options: ['', ''] }])}
              />
            </>
          ) : (
            <p className="type-body text-[var(--stone)]">
              This popup asks no questions.
            </p>
          )}
        </div>
      ) : (
        <ol className="mt-[var(--space-5)] flex flex-col gap-[var(--space-5)]">
          {content.questions.map((q, i) => (
            <li key={i} className="flex flex-col gap-[var(--space-3)]">
              <Field
                label={`Question ${i + 1}`}
                maxLength={questionLimits.text}
                value={q.text}
                disabled={readOnly}
                onChange={(e) => editQuestion(i, { text: e.target.value })}
              />
              <Field
                label="Answers, separated by commas (2 to 6)"
                value={q.options.join(', ')}
                disabled={readOnly}
                onChange={(e) =>
                  editQuestion(i, {
                    options: e.target.value
                      .split(',')
                      .map((o) => o.trimStart().slice(0, questionLimits.option))
                      .slice(0, questionLimits.options)
                  })
                }
                onBlur={(e) =>
                  editQuestion(i, {
                    options: splitOptions(e.target.value)
                  })
                }
              />
              {!readOnly ? (
                <div>
                  <Button
                    label="Remove this question"
                    kind="quiet"
                    onClick={() =>
                      setQuestions(content.questions.filter((_, j) => j !== i))
                    }
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      )}
      {!readOnly &&
      content.questions.length > 0 &&
      content.questions.length < questionLimits.questions ? (
        <div className="mt-[var(--space-4)]">
          <Button
            label="Add a question"
            kind="outline"
            size="row"
            onClick={() =>
              setQuestions([
                ...content.questions,
                { text: '', options: ['', ''] }
              ])
            }
          />
        </div>
      ) : null}
      {content.questions.length > 0 ? (
        <p className="type-caption mt-[var(--space-4)] text-[var(--stone)]">
          Visitors see one question at a time and can go back. A question
          without words or with fewer than two answers is left out when you
          save.
        </p>
      ) : null}
    </Card>
  )
}

export function SignupsSection(
  props: EditorSectionProps & { view: PopupEditorView }
) {
  const { content, change, setValue, source, readOnly, view } = props
  const section: EditorSectionProps = {
    content,
    change,
    setValue,
    source,
    readOnly
  }
  return (
    <Card>
      <div className="flex flex-col gap-[var(--space-5)]">
        <h2 className="type-heading" id="list">
          Sign-ups
        </h2>
        <div className="grid grid-cols-1 gap-[var(--space-4)] lg:grid-cols-2">
          {view.lists.length ? (
            <Select
              label="Klaviyo list"
              hint={
                view.listsAreSample
                  ? 'Sample lists while Klaviyo is in sample mode.'
                  : undefined
              }
              value={content.list?.id ?? ''}
              disabled={readOnly}
              onChange={(e) =>
                change({
                  ...content,
                  list: view.lists.find((l) => l.id === e.target.value) ?? null
                })
              }
            >
              <option value="">Choose a list</option>
              {view.lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} (
                  {l.optIn === 'double'
                    ? 'double opt-in'
                    : l.optIn === 'single'
                      ? 'single opt-in'
                      : 'opt-in unknown'}
                  )
                </option>
              ))}
            </Select>
          ) : (
            <div className="flex flex-col gap-[var(--space-2)]">
              <Field
                label="Klaviyo list ID"
                value={content.list?.id ?? ''}
                disabled={readOnly}
                onChange={(e) =>
                  change({
                    ...content,
                    list: e.target.value.trim()
                      ? {
                          id: e.target.value.trim(),
                          name: e.target.value.trim(),
                          optIn: 'unknown'
                        }
                      : null
                  })
                }
              />
              {view.listsError ? (
                <p className="type-caption text-[var(--stone)]" role="status">
                  Could not read your Klaviyo lists: {view.listsError} Type the
                  list ID instead.
                </p>
              ) : null}
            </div>
          )}
          <p className="type-caption self-end text-[var(--stone)]">
            Sign-ups are kept in GROS. While the Klaviyo write lock is on they
            are not added to Klaviyo, and visitors are told only that the
            sign-up was received.
          </p>
          <TextArea
            label={slotLabels.consentText}
            hint={source('consentText')}
            rows={3}
            maxLength={500}
            value={content.values.consentText}
            disabled={readOnly}
            onChange={(e) => setValue('consentText', e.target.value)}
          />
          <div className="flex flex-col gap-[var(--space-4)]" id="privacyUrl">
            <SourcedField
              {...section}
              slot="privacyUrl"
              maxLength={600}
              placeholder="https://… or /policies/privacy-policy"
            />
            <SourcedField {...section} slot="privacyLabel" />
          </div>
          <label className="type-body flex items-center gap-[var(--space-3)] lg:col-span-2">
            <input
              type="checkbox"
              checked={content.sms.enabled}
              disabled={readOnly}
              onChange={(e) =>
                change({ ...content, sms: { enabled: e.target.checked } })
              }
            />
            Also ask for a phone number for text messages (with its own consent
            box)
          </label>
          {content.sms.enabled ? (
            <TextArea
              label={slotLabels.smsConsentText}
              hint={source('smsConsentText')}
              rows={3}
              maxLength={500}
              value={content.values.smsConsentText}
              disabled={readOnly}
              onChange={(e) => setValue('smsConsentText', e.target.value)}
            />
          ) : null}
        </div>
      </div>
    </Card>
  )
}
