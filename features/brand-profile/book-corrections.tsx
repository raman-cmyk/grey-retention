'use client'

import { useCallback, useId, useState } from 'react'
import {
  ActionAnswers,
  ActionButton,
  type ActionResult,
  type ServerAction
} from '@/components/gros/action'
import { Button, buttonClasses } from '@/components/gros/button'
import { Field } from '@/components/gros/input'
import type { TokenKey } from '@/features/design-engine/tokens'
import {
  correctBrandBookDesign,
  correctBrandBookFacts,
  correctBrandBookLine,
  withdrawBrandBookCorrection
} from './book-actions'
import { designGroups, tokenHelp, tokenLabels } from './book-design'
import { factHelp, factKeys, factLabels, type FactKey } from './book-facts'
import type { CorrectionLine, OwnLine, SeenGroup } from './book-view'
import { linkClass } from './parts'

/**
 * The owner's corrections typed into the Brand book (UI-BRAND-2): Edit
 * on a line of what GROS saw (change it, or remove it), Add a line to a
 * part, Correct facts, and Take back on one of his corrections. Each sends
 * the Brand book version on the page (a newer one is refused); the server
 * checks the owner again. `editable` is false for staff and while the book
 * is being rewritten. The answers show in the card's one place.
 */

/** A server action that closes its editor when it succeeds. */
function useCloseOnSuccess(action: ServerAction, close: () => void) {
  return useCallback(
    async (state: ActionResult, form: FormData) => {
      const result = await action(state, form)
      if (!result.error) close()
      return result
    },
    [action, close]
  )
}

/** "Your correction" under a line in the owner's own words. */
export function OwnMark() {
  return <p className="type-caption text-[var(--forest)]">Your correction</p>
}

/** A quiet button with a spoken label that names its line. */
function QuietToggle({
  label,
  spoken,
  onClick
}: {
  label: string
  spoken: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${label}: ${spoken}`}
      className={buttonClasses('quiet')}
    >
      {label}
    </button>
  )
}

/** Which one editor of the card is open (one main button at a time). */
type Editing = {
  open: boolean
  start: () => void
  close: () => void
}

function LineItem({
  line,
  section,
  version,
  editable,
  editing
}: {
  line: OwnLine
  section: string
  version: number
  editable: boolean
  editing: Editing
}) {
  const { open, start, close } = editing
  const save = useCloseOnSuccess(correctBrandBookLine, close)
  const fields = { version: String(version), section, original: line.text }
  if (open && editable)
    return (
      <li className="flex flex-col gap-[var(--space-3)]">
        <ActionButton
          action={save}
          label="Save line"
          fields={{ ...fields, action: 'replace' }}
          spokenLabel={line.text}
        >
          <Field
            label="Edit this line"
            name="value"
            defaultValue={line.text}
            maxLength={300}
            required
            autoFocus
          />
        </ActionButton>
        <div className="flex flex-wrap items-center gap-[var(--space-3)]">
          <ActionButton
            action={save}
            label="Remove line"
            kind="outline"
            fields={{ ...fields, action: 'remove' }}
            spokenLabel={line.text}
            confirm="Remove this line from your Brand book?"
          />
          <Button kind="quiet" label="Cancel" onClick={close} />
        </div>
      </li>
    )
  return (
    <li className="flex items-center justify-between gap-[var(--space-3)]">
      <div className="flex min-w-0 flex-1 flex-col gap-[var(--space-1)]">
        <p className="type-body break-words">{line.text}</p>
        {line.own ? <OwnMark /> : null}
      </div>
      {editable ? (
        <QuietToggle label="Edit" spoken={line.text} onClick={start} />
      ) : null}
    </li>
  )
}

function AddLine({
  group,
  version,
  editing,
  flush
}: {
  group: SeenGroup
  version: number
  editing: Editing
  /** Straight on the card: the quiet button's text lines up with the lines. */
  flush: boolean
}) {
  const { open, start, close } = editing
  const add = useCloseOnSuccess(correctBrandBookLine, close)
  if (!open)
    return (
      <div className={flush ? '-ml-[var(--space-3)]' : undefined}>
        <QuietToggle label="Add a line" spoken={group.label} onClick={start} />
      </div>
    )
  return (
    <div className="flex flex-col gap-[var(--space-3)]">
      <ActionButton
        action={add}
        label="Add line"
        fields={{
          version: String(version),
          section: group.section,
          action: 'add'
        }}
        spokenLabel={group.label}
      >
        <Field
          label={`New line: ${group.label}`}
          name="value"
          maxLength={300}
          required
          autoFocus
        />
      </ActionButton>
      <div className="-ml-[var(--space-3)]">
        <Button kind="quiet" label="Cancel" onClick={close} />
      </div>
    </div>
  )
}

/**
 * What GROS saw, one tile per part, the owner's lines marked; for the
 * owner, Edit on each line and Add a line on each part.
 */
export function SeenGroups({
  groups,
  version,
  editable,
  compact = false
}: {
  groups: SeenGroup[]
  version: number
  editable: boolean
  /** On Brand: the parts side by side, straight on the card. */
  compact?: boolean
}) {
  const [editing, setEditing] = useState<string | null>(null)
  const close = useCallback(() => setEditing(null), [])
  const editor = (key: string): Editing => ({
    open: editing === key,
    start: () => setEditing(key),
    close
  })
  const parts = groups.map((group) => (
    <div
      key={group.section}
      className={
        compact
          ? 'flex min-w-0 flex-col gap-[var(--space-1)]'
          : 'flex flex-col gap-[var(--space-3)] rounded-[var(--radius-md)] bg-[var(--mist)] px-[var(--space-4)] py-[var(--space-4)]'
      }
    >
      <p className="type-label text-[var(--stone)]">{group.label}</p>
      {group.lines.length ? (
        <ul
          aria-label={group.label}
          className={`flex flex-col ${compact ? 'gap-[var(--space-1)]' : 'gap-[var(--space-3)]'}`}
        >
          {group.lines.map((line) => (
            <LineItem
              key={line.text}
              line={line}
              section={group.section}
              version={version}
              editable={editable}
              editing={editor(`${group.section}\n${line.text}`)}
            />
          ))}
        </ul>
      ) : (
        <p className="type-body text-[var(--stone)]">Nothing seen yet</p>
      )}
      {editable ? (
        <AddLine
          group={group}
          version={version}
          editing={editor(`add\n${group.section}`)}
          flush={compact}
        />
      ) : null}
    </div>
  ))
  return (
    <ActionAnswers>
      {compact ? (
        <div className="grid grid-cols-2 gap-x-[var(--space-10)] gap-y-[var(--space-6)] max-lg:grid-cols-1">
          {parts}
        </div>
      ) : (
        parts
      )}
    </ActionAnswers>
  )
}

/**
 * Correct facts: the four facts as the owner writes them. An empty field
 * makes the fact unknown, so no email claims anything about it.
 */
export function FactsForm({
  texts,
  version,
  corner
}: {
  texts: Record<FactKey, string>
  version: number
  /** Opens from an Edit link in the card's top corner, spoken as this. */
  corner?: string
}) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const save = useCloseOnSuccess(correctBrandBookFacts, close)
  // The version he opened: a change made meanwhile is refused, not replaced.
  const [opened, setOpened] = useState({ texts, version })
  const id = useId()
  const start = () => {
    setOpened({ texts, version })
    setOpen(true)
  }
  return (
    <ActionAnswers>
      {open ? (
        <div className="flex flex-col gap-[var(--space-3)]">
          <ActionButton
            action={save}
            label="Save facts"
            fields={{
              version: String(opened.version),
              ...Object.fromEntries(
                factKeys.map((key) => [`was_${key}`, opened.texts[key]])
              )
            }}
          >
            {factKeys.map((key, i) => (
              <div key={key} className="flex flex-col gap-[var(--space-1)]">
                <Field
                  label={factLabels[key]}
                  name={key}
                  defaultValue={texts[key]}
                  maxLength={40}
                  autoComplete="off"
                  aria-describedby={`${id}-${key}`}
                  autoFocus={i === 0}
                />
                <p
                  id={`${id}-${key}`}
                  className="type-caption text-[var(--stone)]"
                >
                  {factHelp[key]}. Leave it empty if you do not know.
                </p>
              </div>
            ))}
          </ActionButton>
          <div className="-ml-[var(--space-3)]">
            <Button kind="quiet" label="Cancel" onClick={close} />
          </div>
        </div>
      ) : corner ? (
        <button
          type="button"
          aria-label={corner}
          onClick={start}
          className={`${linkClass} absolute top-0 right-0 -my-[7px] min-h-11 cursor-pointer`}
        >
          Edit
        </button>
      ) : (
        <div>
          <Button kind="outline" label="Correct facts" onClick={start} />
        </div>
      )}
    </ActionAnswers>
  )
}

/**
 * PICK-006: Correct design: every token as the owner writes it, by group.
 * An emptied field takes his own correction back, so the website's value
 * (or the default) returns.
 */
export function DesignForm({
  texts,
  own,
  version
}: {
  texts: Record<TokenKey, string>
  own: readonly TokenKey[]
  version: number
}) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const save = useCloseOnSuccess(correctBrandBookDesign, close)
  const id = useId()
  const keys = designGroups.flatMap((g) => g.keys)
  return (
    <ActionAnswers>
      {open ? (
        <div className="flex flex-col gap-[var(--space-3)]">
          <ActionButton
            action={save}
            label="Save design"
            fields={{
              version: String(version),
              ...Object.fromEntries(keys.map((k) => [`was_${k}`, texts[k]])),
              ...Object.fromEntries(own.map((k) => [`own_${k}`, '1'] as const))
            }}
          >
            {designGroups.map((group, g) => (
              <fieldset
                key={group.label}
                className="flex flex-col gap-[var(--space-3)]"
              >
                <legend className="type-label text-[var(--stone)]">
                  {group.label}
                </legend>
                {group.keys.map((key, i) => (
                  <div key={key} className="flex flex-col gap-[var(--space-1)]">
                    <Field
                      label={tokenLabels[key]}
                      name={key}
                      defaultValue={texts[key]}
                      maxLength={40}
                      autoComplete="off"
                      aria-describedby={`${id}-${key.replace('.', '-')}`}
                      autoFocus={g === 0 && i === 0}
                    />
                    <p
                      id={`${id}-${key.replace('.', '-')}`}
                      className="type-caption text-[var(--stone)]"
                    >
                      {tokenHelp(key)}.
                      {own.includes(key)
                        ? ' Leave it empty to go back to your website’s value, or the default when your website has none.'
                        : ''}
                    </p>
                  </div>
                ))}
              </fieldset>
            ))}
          </ActionButton>
          <div className="-ml-[var(--space-3)]">
            <Button kind="quiet" label="Cancel" onClick={close} />
          </div>
        </div>
      ) : (
        <div>
          <Button
            kind="outline"
            label="Correct design"
            onClick={() => setOpen(true)}
          />
        </div>
      )}
    </ActionAnswers>
  )
}

/** The owner's live corrections, each with Take back for the owner. */
export function CorrectionsList({
  corrections,
  version,
  editable,
  assistant
}: {
  corrections: CorrectionLine[]
  version: number
  editable: boolean
  assistant: string
}) {
  return (
    <ActionAnswers>
      <ul
        aria-label="Your corrections"
        className="flex flex-col gap-[var(--space-3)]"
      >
        {corrections.map((c) => (
          <li
            key={c.id}
            className="flex flex-wrap items-center justify-between gap-[var(--space-3)] rounded-[var(--radius-md)] bg-[var(--mist)] px-[var(--space-4)] py-[var(--space-3)]"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-[var(--space-1)]">
              <p className="type-label text-[var(--stone)]">{c.label}</p>
              <p className="type-body break-words">{c.text}</p>
              {c.pending ? (
                <p className="type-caption text-[var(--stone)]">
                  Not in this version yet
                </p>
              ) : null}
            </div>
            {editable ? (
              <ActionButton
                action={withdrawBrandBookCorrection}
                label="Take back"
                kind="quiet"
                size="row"
                fields={{ version: String(version), correction: c.id }}
                spokenLabel={`${c.label}: ${c.text}`}
                confirm={`Take this correction back? The line goes back to what ${assistant} read.`}
              />
            ) : null}
          </li>
        ))}
      </ul>
    </ActionAnswers>
  )
}
