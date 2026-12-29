'use client'

import { useEffect, useRef, useState } from 'react'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { Card } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import { SequenceCardFace } from '@/features/campaign-workspace/sequence-card'
import {
  cardLimits,
  cardThemes,
  cardThemeWords,
  mailLayouts,
  maxCardPictures,
  mailLayoutWords,
  sampleBrand,
  type CardMail,
  type CardTheme,
  type MailLayout,
  type SequenceCard
} from '@/features/campaign-workspace/sequence-cards'
import { resetSequenceCard, saveSequenceCard } from './sequence-card-actions'
import { selectClass } from './ui'

type Side = 'front' | 'back'
const sideWords: Record<Side, string> = {
  front: 'Email in front',
  back: 'Email behind it'
}

/** SEQ-CARDS: one card's words, color and pictures beside the card itself. */
export function SequenceCardEditor({
  card,
  sequence,
  isSuper
}: {
  card: SequenceCard
  /** The sequence's own name in the library. */
  sequence: string
  isSuper: boolean
}) {
  return (
    // The answer stays when a save opens the card's next version.
    <ActionAnswers>
      <Editor
        key={card.revision}
        card={card}
        sequence={sequence}
        isSuper={isSuper}
      />
    </ActionAnswers>
  )
}

function Editor({
  card,
  sequence,
  isSuper
}: {
  card: SequenceCard
  sequence: string
  isSuper: boolean
}) {
  const [draft, setDraft] = useState(card)
  const [chosen, setChosen] = useState<Record<Side, string | null>>({
    front: null,
    back: null
  })
  const [tooLarge, setTooLarge] = useState<Side | null>(null)
  /** The chosen files' sizes, and the addresses to let go of at the end. */
  const sizes = useRef<Record<Side, number>>({ front: 0, back: 0 })
  const addresses = useRef<string[]>([])
  /** False: the pictures together are too large, so this one is not taken. */
  const choose = (side: Side, file: File | undefined) => {
    const other = sizes.current[side === 'front' ? 'back' : 'front']
    const fits = (file?.size ?? 0) + other <= maxCardPictures
    const url = file && fits ? URL.createObjectURL(file) : null
    if (url) addresses.current.push(url)
    sizes.current[side] = url ? file!.size : 0
    setTooLarge(fits ? null : side)
    setChosen((now) => ({ ...now, [side]: url }))
    return fits
  }
  useEffect(() => {
    const made = addresses.current
    return () => made.forEach((url) => URL.revokeObjectURL(url))
  }, [])
  const change = (side: Side, next: Partial<CardMail>) =>
    setDraft((now) => ({ ...now, [side]: { ...now[side], ...next } }))
  const fields = { playbook: card.id, expected: String(card.revision) }
  const preview = (
    <div className="flex w-[300px] max-w-full shrink-0 flex-col gap-[var(--space-3)] lg:sticky lg:top-[var(--space-8)]">
      <div className="sequence-card is-still" data-theme={draft.theme}>
        <SequenceCardFace card={draft} brand={sampleBrand} pictures={chosen} />
      </div>
      <p className="type-caption text-[var(--stone)]">
        In a store: its own name, color and photos. The number of messages and
        days comes from the sequence.
      </p>
    </div>
  )
  return (
    <div className="flex flex-col items-start gap-[var(--space-8)] lg:flex-row">
      {preview}
      <div className="w-full min-w-0 flex-1">
        <Card label="Card">
          {isSuper ? (
            <div className="flex flex-col gap-[var(--space-5)]">
              <ActionButton
                action={saveSequenceCard}
                label="Save"
                fields={{
                  ...fields,
                  'front.picture': draft.front.picture ?? '',
                  'back.picture': draft.back.picture ?? ''
                }}
              >
                <Field
                  label="Name"
                  name="name"
                  required
                  maxLength={cardLimits.name}
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
                <Select
                  label="Card color"
                  name="theme"
                  value={draft.theme}
                  options={cardThemes.map((t) => [t, cardThemeWords[t]])}
                  onChange={(v) =>
                    setDraft({ ...draft, theme: v as CardTheme })
                  }
                />
                <Field
                  label="Text message (empty shows none)"
                  name="text"
                  maxLength={cardLimits.text}
                  value={draft.text}
                  onChange={(e) => setDraft({ ...draft, text: e.target.value })}
                />
                {(['front', 'back'] as const).map((side) => (
                  <MailFields
                    key={side}
                    side={side}
                    mail={draft[side]}
                    chosen={chosen[side]}
                    change={(next) => change(side, next)}
                    choose={(file) => choose(side, file)}
                    tooLarge={tooLarge === side}
                  />
                ))}
                <label className="type-body flex min-h-[44px] items-center gap-[var(--space-3)]">
                  <input
                    type="checkbox"
                    name="hidden"
                    checked={draft.hidden}
                    onChange={(e) =>
                      setDraft({ ...draft, hidden: e.target.checked })
                    }
                    className="h-[20px] w-[20px] accent-[var(--forest)]"
                  />
                  Hide this card from every store
                </label>
              </ActionButton>
              {card.changed ? (
                <ActionButton
                  action={resetSequenceCard}
                  label="Back to the original"
                  kind="outline"
                  fields={fields}
                  confirm={`Put the ${sequence} card back to its original?`}
                />
              ) : null}
            </div>
          ) : (
            <p className="type-body text-[var(--stone)]">
              Only a super admin can change this card.
            </p>
          )}
        </Card>
      </div>
    </div>
  )
}

function Select({
  label,
  name,
  value,
  options,
  onChange
}: {
  label: string
  name: string
  value: string
  options: [string, string][]
  onChange: (value: string) => void
}) {
  return (
    <label className="flex flex-col gap-[var(--space-2)]">
      <span className="gros-field-label">{label}</span>
      <select
        name={name}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={selectClass}
      >
        {options.map(([id, words]) => (
          <option key={id} value={id}>
            {words}
          </option>
        ))}
      </select>
    </label>
  )
}

function MailFields({
  side,
  mail,
  chosen,
  change,
  choose,
  tooLarge
}: {
  side: Side
  mail: CardMail
  chosen: string | null
  change: (next: Partial<CardMail>) => void
  choose: (file: File | undefined) => boolean
  tooLarge: boolean
}) {
  const letter = mail.layout === 'letter'
  return (
    <fieldset className="flex min-w-0 flex-col gap-[var(--space-4)] border-t border-[var(--mist)] pt-[var(--space-5)]">
      <legend className="type-body-strong float-left w-full">
        {sideWords[side]}
      </legend>
      <Select
        label="Layout"
        name={`${side}.layout`}
        value={mail.layout}
        options={mailLayouts.map((l) => [l, mailLayoutWords[l]])}
        onChange={(v) => change({ layout: v as MailLayout })}
      />
      <Field
        label="Headline"
        name={`${side}.headline`}
        required
        maxLength={cardLimits.headline}
        value={mail.headline}
        onChange={(e) => change({ headline: e.target.value })}
      />
      <label className="flex flex-col gap-[var(--space-2)]">
        <span className="gros-field-label">Text</span>
        <textarea
          name={`${side}.body`}
          rows={letter ? 5 : 2}
          maxLength={cardLimits.body}
          value={mail.body}
          onChange={(e) => change({ body: e.target.value })}
          className="gros-input w-full resize-y bg-[var(--mist)] py-[var(--space-3)] text-[var(--ink)] focus:bg-[var(--white)]"
          style={{ height: 'auto' }}
        />
      </label>
      {/* Kept while the layout is a letter, so a chosen picture stays. */}
      <div className={letter ? 'hidden' : 'flex flex-col gap-[var(--space-4)]'}>
        <Field
          label="Button (empty shows none)"
          name={`${side}.button`}
          maxLength={cardLimits.button}
          value={mail.button}
          onChange={(e) => change({ button: e.target.value })}
        />
        <label className="flex flex-col gap-[var(--space-2)]">
          <span className="gros-field-label">
            Picture (empty shows each store’s own photos)
          </span>
          <input
            type="file"
            name={`${side}.file`}
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              if (!choose(e.target.files?.[0])) e.target.value = ''
            }}
            className="type-body text-[var(--stone)] file:mr-[var(--space-4)] file:h-[44px] file:cursor-pointer file:rounded-[var(--radius-pill)] file:border-0 file:bg-[var(--mist)] file:px-[var(--space-5)] file:font-semibold file:text-[var(--forest)]"
          />
        </label>
        {tooLarge ? (
          <p role="alert" className="type-caption text-[var(--signal-ink)]">
            Choose pictures under 4 MB in total.
          </p>
        ) : null}
        {mail.picture && !chosen ? (
          <button
            type="button"
            onClick={() => change({ picture: null })}
            className="type-body-strong min-h-[44px] w-fit cursor-pointer text-[var(--forest)]"
          >
            Use each store’s own photos
          </button>
        ) : null}
      </div>
    </fieldset>
  )
}
