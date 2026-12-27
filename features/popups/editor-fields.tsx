'use client'

import { Button } from '@/components/gros/button'
import { Field } from '@/components/gros/input'
import { suggestedQuestions } from './brand-values'
import { questionLimits, type Question } from './content'
import { Select, TextArea } from './controls'
import { OfferChooser } from './offer-chooser'
import { changeOffer } from './offer-pick'
import type { PopupEditorView } from './page-model'
import { textLimits } from './slots'
import { SourcedField, type EditorSectionProps } from './ui-field'

/**
 * POP-001: the few fields beside the preview: name, offer, headline and
 * intro text, questions (only when the popup asks some, or the owner adds
 * them), the Klaviyo list and when it shows. Everything else is Advanced.
 */

const deviceWords = {
  all: 'Phones and computers',
  desktop: 'Computers only',
  mobile: 'Phones only'
} as const

export function MainFields(
  props: EditorSectionProps & {
    view: PopupEditorView
    name: string
    setName: (v: string) => void
    reveal: boolean
  }
) {
  const { content, change, setValue, source, readOnly, view, name, setName } =
    props
  const section: EditorSectionProps = {
    content,
    change,
    setValue,
    source,
    readOnly
  }
  const d = content.display
  const setDisplay = (next: Partial<typeof d>) =>
    change({ ...content, display: { ...d, ...next } })
  return (
    <>
      <Field
        label="Popup name"
        value={name}
        maxLength={80}
        disabled={readOnly}
        onChange={(e) => setName(e.target.value)}
      />

      <OfferChooser
        codes={view.codes}
        offers={view.offers}
        newVisitor={view.newVisitor}
        value={content.offer}
        onChange={(offer) => change(changeOffer(content, offer, view))}
        disabled={readOnly}
      />

      <SourcedField slot="heading" {...section} />
      <TextArea
        label="Intro text"
        rows={3}
        maxLength={textLimits.body}
        value={content.values.body}
        disabled={readOnly}
        srHint={source('body')}
        onChange={(e) => setValue('body', e.target.value)}
      />

      <Questions {...section} brandName={view.brandName} />

      {view.lists.length ? (
        <Select
          label="Klaviyo list"
          hint={
            view.listsAreSample
              ? 'Sample lists: Klaviyo is not connected.'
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
              {l.name}
            </option>
          ))}
        </Select>
      ) : (
        <Field
          label="Klaviyo list ID"
          value={content.list?.id ?? ''}
          disabled={readOnly}
          error={
            view.listsError
              ? `Could not read your lists. ${view.listsError}`
              : undefined
          }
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
      )}

      <div className="grid grid-cols-2 gap-[var(--space-3)]">
        <Field
          label="Shows after (seconds)"
          type="number"
          min={0}
          max={120}
          value={d.delaySeconds}
          disabled={readOnly}
          onChange={(e) => setDisplay({ delaySeconds: Number(e.target.value) })}
        />
        <Select
          label="On"
          value={d.devices}
          disabled={readOnly}
          onChange={(e) =>
            setDisplay({ devices: e.target.value as typeof d.devices })
          }
        >
          {(Object.keys(deviceWords) as (keyof typeof deviceWords)[]).map(
            (k) => (
              <option key={k} value={k}>
                {deviceWords[k]}
              </option>
            )
          )}
        </Select>
      </div>
    </>
  )
}

/** Up to four one-tap questions before the sign-up; each answer reaches Klaviyo. */
export function Questions(props: EditorSectionProps & { brandName: string }) {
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
  if (content.questions.length === 0) {
    if (readOnly) return null
    return (
      <div className="flex flex-wrap items-center justify-between gap-[var(--space-2)]">
        <p className="gros-field-label text-[var(--ink)]">Questions</p>
        <Button
          label="Add questions"
          kind="quiet"
          onClick={() => setQuestions(suggestedQuestions(brandName))}
        />
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-[var(--space-3)]">
      <p className="gros-field-label text-[var(--ink)]">Questions</p>
      <ol className="flex flex-col gap-[var(--space-4)]">
        {content.questions.map((q, i) => (
          <li key={i} className="flex flex-col gap-[var(--space-2)]">
            <Field
              label={`Question ${i + 1}`}
              maxLength={questionLimits.text}
              value={q.text}
              disabled={readOnly}
              onChange={(e) => editQuestion(i, { text: e.target.value })}
            />
            <Field
              label="Answers, separated by commas"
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
                editQuestion(i, { options: splitOptions(e.target.value) })
              }
            />
            {!readOnly ? (
              <div>
                <Button
                  label="Remove"
                  kind="quiet"
                  aria-label={`Remove question ${i + 1}`}
                  onClick={() =>
                    setQuestions(content.questions.filter((_, j) => j !== i))
                  }
                />
              </div>
            ) : null}
          </li>
        ))}
      </ol>
      {!readOnly && content.questions.length < questionLimits.questions ? (
        <div>
          <Button
            label="Add a question"
            kind="quiet"
            onClick={() =>
              setQuestions([
                ...content.questions,
                { text: '', options: ['', ''] }
              ])
            }
          />
        </div>
      ) : null}
    </div>
  )
}
