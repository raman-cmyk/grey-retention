'use client'

import type { Route } from 'next'
import { useId, useState } from 'react'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink, buttonClasses } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import type {
  LibraryPrompt,
  PromptCard
} from '@/features/autopilot-prompts/library'
import { generalKey, promptLimits } from '@/features/autopilot-prompts/limits'
import type { PromptVersion } from '@/features/autopilot-prompts/read'
import {
  resetAutopilotPrompt,
  saveAutopilotPrompt
} from './autopilot-prompt-actions'
import { ClosedForm, moment } from './ui'

/** The industries a strategy can be for: their keys and names. */
type Choices = { key: string; name: string }[]

/** AUTO-PROMPT-001: one industry's or one strategy's prompt. */
export function AutopilotPromptEditor(props: {
  prompt: LibraryPrompt
  industries: Choices
  /** The texts it had before, newest first. */
  versions?: PromptVersion[]
  isSuper: boolean
}) {
  const { key, revision } = props.prompt
  return (
    // The answer stays when a save opens the prompt's next version.
    <ActionAnswers>
      <Editor key={`${key} ${revision}`} {...props} />
    </ActionAnswers>
  )
}

function Editor({
  prompt,
  industries,
  versions = [],
  isSuper
}: {
  prompt: LibraryPrompt
  industries: Choices
  versions?: PromptVersion[]
  isSuper: boolean
}) {
  /** Without industries that were deleted: they cannot be seen here. */
  const known = (from: PromptCard): PromptCard =>
    from.kind === 'strategy' && from.industries
      ? {
          ...from,
          industries: from.industries.filter((key) =>
            industries.some((c) => c.key === key)
          )
        }
      : from
  const [card, setCard] = useState<PromptCard>(() => known(prompt.card))
  // One word a line, or with commas: kept as typed until it is saved.
  const [words, setWords] = useState(
    prompt.card.kind === 'industry' ? prompt.card.words.join(', ') : ''
  )
  const fields = { key: prompt.key, expected: String(prompt.revision) }
  const set = (change: { name?: string; text?: string; off?: boolean }) =>
    setCard({ ...card, ...change })

  // The one in use is not an earlier one; after a reset, all of them are.
  const earlier = versions.filter(
    (v) => !prompt.changed || v.revision !== prompt.revision
  )

  if (!isSuper)
    return (
      <Card label="Prompt">
        <div className="flex max-w-[760px] flex-col gap-[var(--space-4)]">
          {card.kind === 'strategy' ? (
            <p className="type-body">
              <span className="type-body-strong">Use it when: </span>
              {card.when}
            </p>
          ) : null}
          <p className="type-body whitespace-pre-line">{card.text}</p>
          {card.kind === 'industry' && card.words.length ? (
            <p className="type-body">
              <span className="type-body-strong">Stores that sell: </span>
              {card.words.join(', ')}
            </p>
          ) : null}
          {card.kind === 'strategy' && card.industries ? (
            <p className="type-body">
              <span className="type-body-strong">Only for: </span>
              {industries
                .filter((c) => card.industries!.includes(c.key))
                .map((c) => c.name)
                .join(', ') || 'an industry that was deleted'}
            </p>
          ) : null}
          {card.off ? <p className="type-body-strong">Switched off</p> : null}
          <p className="type-body text-[var(--stone)]">
            Only a super admin can change this prompt.
          </p>
        </div>
      </Card>
    )
  const toSave: PromptCard =
    card.kind === 'industry'
      ? {
          ...card,
          words: words
            .split(/[,\n]/)
            .map((w) => w.trim())
            .filter(Boolean)
        }
      : card
  return (
    <div className="flex flex-col gap-[var(--space-5)]">
      <ActionButton
        action={saveAutopilotPrompt}
        label="Save"
        fields={{ ...fields, card: JSON.stringify(toSave) }}
      >
        <Card label="Prompt">
          <div className="flex max-w-[760px] flex-col gap-[var(--space-5)]">
            <Field
              label="Name"
              maxLength={promptLimits.name}
              value={card.name}
              onChange={(e) => set({ name: e.target.value })}
            />
            {card.kind === 'industry' && prompt.own ? (
              <Area
                label="Words for what these stores sell, with commas"
                help="A store is in this industry when its own description has one of these words. For example: coffee, espresso, beans."
                rows={2}
                value={words}
                onChange={setWords}
              />
            ) : null}
            {card.kind === 'strategy' ? (
              <Area
                label="When to use it"
                help="Autopilot reads this line to choose between the strategies."
                rows={2}
                maxLength={promptLimits.when}
                value={card.when}
                onChange={(when) => setCard({ ...card, when })}
              />
            ) : null}
            <Area
              label={
                card.kind === 'strategy'
                  ? 'What Autopilot does then'
                  : 'What Autopilot is told about these stores'
              }
              rows={12}
              maxLength={promptLimits.text}
              count
              value={card.text}
              onChange={(text) => set({ text })}
            />
            {card.kind === 'strategy' ? (
              <Industries
                choices={industries}
                chosen={card.industries}
                change={(next) => setCard({ ...card, industries: next })}
              />
            ) : null}
            {prompt.key === generalKey ? null : (
              <Check
                label={
                  card.kind === 'strategy'
                    ? 'Switch off: Autopilot does not use this strategy'
                    : prompt.own
                      ? 'Switch off: these stores get the prompt of their wider industry'
                      : 'Switch off: these stores get “Every other store”'
                }
                checked={card.off}
                onChange={(off) => set({ off })}
              />
            )}
          </div>
        </Card>
      </ActionButton>
      {earlier.length ? (
        <ClosedForm label="Earlier versions" wide>
          <ul className="flex flex-col gap-[var(--space-4)]">
            {earlier.map((v) => (
              <li
                key={v.revision}
                className="flex flex-col items-start gap-[var(--space-3)] rounded-[var(--radius-md)] bg-[var(--white)] p-[var(--space-5)]"
              >
                <span className="type-body-strong">
                  {v.card.name}, saved {moment(v.savedAt)}
                </span>
                <p className="type-body max-w-[760px] whitespace-pre-line text-[var(--stone)]">
                  {v.card.text}
                </p>
                <button
                  type="button"
                  aria-label={`Bring back the version of ${moment(v.savedAt)}`}
                  onClick={() => {
                    setCard(known(v.card))
                    if (v.card.kind === 'industry')
                      setWords(v.card.words.join(', '))
                    window.scrollTo({ top: 0 })
                  }}
                  className={buttonClasses('outline', 'row')}
                >
                  Bring back
                </button>
              </li>
            ))}
          </ul>
          <p className="type-caption text-[var(--stone)]">
            Bring back fills in the older text above. Press Save to use it.
          </p>
        </ClosedForm>
      ) : null}
      <div className="flex flex-wrap items-start gap-[var(--space-3)]">
        {prompt.revision || !prompt.own ? (
          <ButtonLink
            href={`/admin/autopilot/new?copy=${prompt.key}` as Route}
            label="Make a copy"
            kind="outline"
          />
        ) : null}
        {prompt.changed && prompt.revision ? (
          <ActionButton
            action={resetAutopilotPrompt}
            label={prompt.own ? 'Delete prompt' : 'Back to the original'}
            kind="outline"
            fields={fields}
            confirm={
              prompt.own
                ? `Delete ${prompt.card.name}?`
                : `Put ${prompt.card.name} back to its original?`
            }
          />
        ) : null}
      </div>
    </div>
  )
}

function Industries({
  choices,
  chosen,
  change
}: {
  choices: Choices
  /** Null: every store. */
  chosen: string[] | null
  change: (keys: string[] | null) => void
}) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-[var(--space-2)]">
      <legend className="gros-field-label float-left w-full">
        Which stores it is for
      </legend>
      {(
        [
          [false, 'Every store'],
          [true, 'Only some industries']
        ] as const
      ).map(([value, label]) => (
        <label
          key={label}
          className="type-body flex min-h-[44px] items-center gap-[var(--space-3)]"
        >
          <input
            type="radio"
            checked={(chosen !== null) === value}
            onChange={() => change(value ? [] : null)}
            className="h-[20px] w-[20px] accent-[var(--forest)]"
          />
          {label}
        </label>
      ))}
      {chosen ? (
        <div className="grid gap-x-[var(--space-4)] pl-[var(--space-8)] sm:grid-cols-2 lg:grid-cols-3">
          {choices.map(({ key, name }) => (
            <Check
              key={key}
              label={name}
              checked={chosen.includes(key)}
              onChange={(on) =>
                change(on ? [...chosen, key] : chosen.filter((k) => k !== key))
              }
            />
          ))}
        </div>
      ) : null}
    </fieldset>
  )
}

function Area({
  label,
  help,
  rows,
  value,
  maxLength,
  count = false,
  onChange
}: {
  label: string
  help?: string
  rows: number
  value: string
  maxLength?: number
  count?: boolean
  onChange: (value: string) => void
}) {
  const id = useId()
  return (
    <div className="flex flex-col gap-[var(--space-2)]">
      <label htmlFor={id} className="gros-field-label">
        {label}
      </label>
      {help ? (
        <p id={`${id}-help`} className="type-caption text-[var(--stone)]">
          {help}
        </p>
      ) : null}
      <textarea
        id={id}
        rows={rows}
        value={value}
        maxLength={maxLength}
        aria-describedby={help ? `${id}-help` : undefined}
        onChange={(e) => onChange(e.target.value)}
        className="gros-input w-full resize-y bg-[var(--mist)] py-[var(--space-3)] text-[var(--ink)] focus:bg-[var(--white)]"
        style={{ height: 'auto' }}
      />
      {count && maxLength ? (
        <p className="type-caption text-[var(--stone)]">
          {value.length.toLocaleString('en')} of{' '}
          {maxLength.toLocaleString('en')} characters
        </p>
      ) : null}
    </div>
  )
}

function Check({
  label,
  checked,
  onChange
}: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label className="type-body flex min-h-[44px] items-center gap-[var(--space-3)]">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-[20px] w-[20px] shrink-0 accent-[var(--forest)]"
      />
      {label}
    </label>
  )
}
