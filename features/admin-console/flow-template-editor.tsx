'use client'

import type { Route } from 'next'
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink, buttonClasses } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import { ExampleMessage } from '@/features/journey/example-message'
import styles from '@/features/journey/journey.module.css'
import {
  emailAt,
  mostMessages,
  recipes,
  sendsWhen,
  type FlowKind
} from '@/features/journey/recipes'
import {
  templateGroups,
  type TemplateGroup
} from '@/features/journey/template-groups'
import {
  cardLimits,
  maxTemplatePictures,
  mayOffer,
  mayShowProducts,
  shownMessage,
  type CardEmail,
  type CardMessage,
  type LibraryTemplate,
  type TemplateCard
} from '@/features/journey/template-library'
import type {
  SampleGround,
  SampleShape
} from '@/features/journey/template-samples'
import { day, hour, minutesOf, roomFor } from '@/features/journey/times'
import { maxTextWords } from '@/features/journey/words'
import { cn } from '@/lib/utils'
import { resetFlowTemplate, saveFlowTemplate } from './flow-template-actions'

/** As tall as the text fields these stand beside. */
const inputClass =
  'gros-input w-full bg-[var(--mist)] text-[var(--ink)] focus:bg-[var(--white)]'

const grounds: [SampleGround, string][] = [
  ['white', 'White'],
  ['forest', 'Dark green'],
  ['lime', 'Lime'],
  ['soft', 'Light lime']
]
const shapes: [SampleShape, string][] = [
  ['bottle', 'Bottle'],
  ['jar', 'Jar'],
  ['box', 'Box'],
  ['bag', 'Bag']
]
const units = [
  [1, 'minutes'],
  [hour, 'hours'],
  [day, 'days']
] as const
type Unit = (typeof units)[number][0]

/** A message on the page, with a name that stays while it moves. */
type Draft = { id: number; message: CardMessage; file: string | null }

/** What an example email holds beside its words. */
const parts = [
  ['none', 'Nothing more'],
  ['above', 'A drawn product above the words'],
  ['below', 'A drawn product below the words'],
  ['products', 'A list of products'],
  ['questions', 'Questions'],
  ['tips', 'Numbered tips'],
  ['quote', 'A customer’s words']
] as const
type Part = (typeof parts)[number][0]
type Example = CardEmail['example']
const partOf = (e: Example): Part =>
  e.picture
    ? e.picture.first
      ? 'above'
      : 'below'
    : e.products
      ? 'products'
      : e.questions
        ? 'questions'
        : e.tips
          ? 'tips'
          : e.quote !== undefined
            ? 'quote'
            : 'none'
const withPart = (
  { ground, title, body, button, design, picture }: Example,
  part: Part
): Example => {
  const shape = picture?.shape ?? 'bottle'
  return {
    ground,
    title,
    body,
    button,
    ...(design ? { design } : {}),
    ...(part === 'above' ? { picture: { shape, first: true as const } } : {}),
    ...(part === 'below' ? { picture: { shape } } : {}),
    ...(part === 'products' ? { products: ['For every day'] } : {}),
    ...(part === 'questions' ? { questions: ['How does it work?'] } : {}),
    ...(part === 'tips' ? { tips: ['How to use it'] } : {}),
    ...(part === 'quote' ? { quote: 'Your customer’s own words go here.' } : {})
  }
}
const filled = (lines?: string[]) => lines?.filter((l) => l.trim())
/** The card as it is saved: no empty lines. */
const toSave = (card: TemplateCard, drafts: Draft[]): TemplateCard => ({
  ...card,
  messages: drafts.map(({ message: m }) => {
    if (m.channel === 'text') return m
    const { products, questions, tips } = m.example
    return {
      ...m,
      example: {
        ...m.example,
        ...(products ? { products: filled(products) } : {}),
        ...(questions ? { questions: filled(questions) } : {}),
        ...(tips ? { tips: filled(tips) } : {})
      }
    }
  })
})

/** FLOW-TEMPLATES-001: one template's messages beside how stores see them. */
export function FlowTemplateEditor({
  template,
  isSuper
}: {
  template: LibraryTemplate
  isSuper: boolean
}) {
  return (
    // The answer stays when a save opens the template's next version.
    <ActionAnswers>
      <Editor
        key={`${template.key} ${template.revision}`}
        template={template}
        isSuper={isSuper}
      />
    </ActionAnswers>
  )
}

function Editor({
  template,
  isSuper
}: {
  template: LibraryTemplate
  isSuper: boolean
}) {
  const [card, setCard] = useState(template.card)
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    template.card.messages.map((message, id) => ({ id, message, file: null }))
  )
  const [tooLarge, setTooLarge] = useState<number | null>(null)
  const next = useRef(drafts.length)
  /** The chosen files' sizes, and the addresses to let go of at the end. */
  const sizes = useRef(new Map<number, number>())
  const addresses = useRef<string[]>([])
  useEffect(() => {
    const made = addresses.current
    return () => made.forEach((url) => URL.revokeObjectURL(url))
  }, [])
  const patch = (id: number, change: Partial<Draft>) =>
    setDrafts((now) => now.map((d) => (d.id === id ? { ...d, ...change } : d)))
  /** False: the pictures together are too large, so this one is not taken. */
  const choose = (id: number, file: File | undefined) => {
    sizes.current.delete(id)
    const others = [...sizes.current.values()].reduce((a, b) => a + b, 0)
    const fits = (file?.size ?? 0) + others <= maxTemplatePictures
    const url = file && fits ? URL.createObjectURL(file) : null
    if (url) {
      addresses.current.push(url)
      sizes.current.set(id, file!.size)
    }
    setTooLarge(fits ? null : id)
    patch(id, { file: url })
    return fits
  }
  const add = (channel: 'email' | 'text') => {
    const timed = drafts
      .map(({ message: m }, i) => ({
        position: i + 1,
        ...(m.channel === 'text' ? { channel: 'text' as const } : {}),
        waitHours: m.waitHours,
        waitMinutes: m.waitMinutes
      }))
      .sort((a, b) => minutesOf(a) - minutesOf(b))
    const last = timed.at(-1)
    const at =
      roomFor(card.kind, timed, channel) ?? (last ? minutesOf(last) : 0) + day
    const id = next.current++
    setDrafts((now) => [
      ...now,
      { id, message: newMessage(channel, at), file: null }
    ])
  }
  const remove = (id: number) => {
    sizes.current.delete(id)
    setDrafts((now) => now.filter((d) => d.id !== id))
  }
  const { stopWords } = recipes[card.kind]
  const fields = {
    key: template.key,
    expected: String(template.revision)
  }
  const starts = `Starts when ${sendsWhen(card.kind)}.${stopWords ? ` Stops when ${stopWords}.` : ''}`

  if (!isSuper)
    return (
      <Card label="Template">
        <p className="type-body text-[var(--stone)]">
          {starts} Only a super admin can change this template.
        </p>
      </Card>
    )
  return (
    <div className="flex flex-col gap-[var(--space-5)]">
      <ActionButton
        action={saveFlowTemplate}
        label="Save"
        fields={{ ...fields, card: JSON.stringify(toSave(card, drafts)) }}
      >
        <Card label="Template">
          <div className="flex flex-col gap-[var(--space-5)]">
            <p className="type-body text-[var(--stone)]">{starts}</p>
            <div className="grid gap-[var(--space-4)] md:grid-cols-2">
              <Field
                label="Name"
                maxLength={cardLimits.name}
                value={card.name}
                onChange={(e) => setCard({ ...card, name: e.target.value })}
              />
              <Select
                label="Menu"
                value={card.group}
                options={templateGroups}
                onChange={(group) =>
                  setCard({ ...card, group: group as TemplateGroup })
                }
              />
            </div>
            <Check
              label="Hide this template from every store"
              checked={card.hidden}
              onChange={(hidden) => setCard({ ...card, hidden })}
            />
          </div>
        </Card>
        {drafts.map((draft, i) => (
          <Message
            key={draft.id}
            place={i}
            kind={card.kind}
            draft={draft}
            change={(message) => patch(draft.id, { message })}
            choose={(file) => choose(draft.id, file)}
            tooLarge={tooLarge === draft.id}
            remove={drafts.length > 1 ? () => remove(draft.id) : null}
          />
        ))}
        {drafts.length < mostMessages ? (
          <div className="flex flex-wrap gap-[var(--space-3)]">
            <button
              type="button"
              onClick={() => add('email')}
              className={buttonClasses('outline', 'row')}
            >
              Add an email
            </button>
            <button
              type="button"
              onClick={() => add('text')}
              className={buttonClasses('outline', 'row')}
            >
              Add a text
            </button>
          </div>
        ) : null}
      </ActionButton>
      <div className="flex flex-wrap items-start gap-[var(--space-3)]">
        {template.revision || !template.own ? (
          <ButtonLink
            href={`/admin/flow-templates/new?copy=${template.key}` as Route}
            label="Make a copy"
            kind="outline"
          />
        ) : null}
        {template.changed && template.revision ? (
          <ActionButton
            action={resetFlowTemplate}
            label={template.own ? 'Delete template' : 'Back to the original'}
            kind="outline"
            fields={fields}
            confirm={
              template.own
                ? `Delete ${template.card.name}? Flows built from it stay.`
                : `Put ${template.card.name} back to its original?`
            }
          />
        ) : null}
      </div>
    </div>
  )
}

const newMessage = (
  channel: 'email' | 'text',
  minutes: number
): CardMessage => {
  const said = {
    waitHours: Math.floor(minutes / hour),
    waitMinutes: minutes % hour,
    title: '',
    goal: 'Give the reader one more good reason to come to the store.',
    angle:
      'Pick one true thing about this store that no other message of the flow is about, and keep to it. No discount and no pressure.'
  }
  return channel === 'text'
    ? { channel, ...said, example: '' }
    : {
        channel,
        ...said,
        example: {
          ground: 'white',
          title: '',
          body: '',
          button: 'Visit the store',
          picture: { shape: 'bottle' }
        }
      }
}

function Message({
  place,
  kind,
  draft: { message, file },
  change,
  choose,
  tooLarge,
  remove
}: {
  place: number
  kind: FlowKind
  draft: Draft
  change: (message: CardMessage) => void
  choose: (file: File | undefined) => boolean
  tooLarge: boolean
  /** Null: a flow keeps at least one message. */
  remove: (() => void) | null
}) {
  const shown = shownMessage(kind, message)
  if (file && shown.channel === 'email')
    shown.email = { ...shown.email, design: file }
  const name = `Message ${place + 1}`
  return (
    <Card label={name}>
      <div className="flex flex-col gap-[var(--space-5)]">
        <div className="flex items-center justify-between gap-[var(--space-4)]">
          <h2 className="type-heading">
            {name}
            <span className="type-body ml-[var(--space-3)] text-[var(--stone)]">
              {message.channel === 'text' ? 'Text' : 'Email'} ·{' '}
              {emailAt(kind, message.waitHours, message.waitMinutes)}
            </span>
          </h2>
          {remove ? (
            <button
              type="button"
              onClick={remove}
              aria-label={`Remove ${name.toLowerCase()}`}
              className={buttonClasses('outline', 'row')}
            >
              Remove
            </button>
          ) : null}
        </div>
        <div className="flex flex-col gap-[var(--space-8)] lg:flex-row">
          <div className="shrink-0 self-start rounded-[var(--radius-md)] bg-[var(--mist)] p-[var(--space-4)] lg:sticky lg:top-[var(--space-8)]">
            <div
              className={styles.small}
              data-text={message.channel === 'text'}
              style={{ '--shown': 0.7 } as CSSProperties}
            >
              <ExampleMessage message={shown} />
            </div>
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-[var(--space-6)]">
            <Part title="What stores see">
              <Field
                label="What it is about"
                maxLength={cardLimits.title}
                value={message.title}
                onChange={(e) => change({ ...message, title: e.target.value })}
              />
              <Wait message={message} change={change} />
              {message.channel === 'text' ? (
                <Area
                  label="Example text"
                  rows={3}
                  maxLength={maxTextWords}
                  value={message.example}
                  onChange={(example) => change({ ...message, example })}
                />
              ) : (
                <ExampleFields
                  example={message.example}
                  change={(example) => change({ ...message, example })}
                  place={place}
                  chosen={!!file}
                  choose={choose}
                  tooLarge={tooLarge}
                />
              )}
            </Part>
            <Part title="What Claude is told when it writes this">
              <Area
                label="Goal"
                rows={2}
                maxLength={cardLimits.goal}
                value={message.goal}
                onChange={(goal) => change({ ...message, goal })}
              />
              <Area
                label="How to write it"
                rows={4}
                maxLength={cardLimits.angle}
                value={message.angle}
                onChange={(angle) => change({ ...message, angle })}
              />
              {message.channel === 'email' ? (
                <ClaudeEmail kind={kind} message={message} change={change} />
              ) : null}
            </Part>
          </div>
        </div>
      </div>
    </Card>
  )
}

function ClaudeEmail({
  kind,
  message,
  change
}: {
  kind: FlowKind
  message: CardEmail
  change: (message: CardMessage) => void
}) {
  const { products, offer, ...rest } = message
  return (
    <>
      {mayShowProducts(kind) ? (
        <Check
          label="Show a few of the store’s products"
          checked={!!products}
          onChange={(on) =>
            change({
              ...rest,
              ...(offer ? { offer } : {}),
              ...(on ? { products: 3 } : {})
            })
          }
        />
      ) : null}
      {mayOffer(kind) ? (
        <>
          <Select
            label="The store’s discount code"
            value={offer?.pick ?? 'none'}
            options={[
              ['none', 'No code'],
              ['lowest', 'The smallest one that fits'],
              ['highest', 'The biggest one']
            ]}
            onChange={(pick) =>
              change({
                ...rest,
                ...(products ? { products } : {}),
                ...(pick === 'lowest' || pick === 'highest'
                  ? { offer: { pick, angle: offer?.angle ?? message.angle } }
                  : {})
              })
            }
          />
          {offer ? (
            <Area
              label="How to write it with the code"
              rows={4}
              maxLength={cardLimits.angle}
              value={offer.angle}
              onChange={(angle) =>
                change({ ...message, offer: { ...offer, angle } })
              }
            />
          ) : null}
        </>
      ) : null}
    </>
  )
}

function ExampleFields({
  example,
  change,
  place,
  chosen,
  choose,
  tooLarge
}: {
  example: Example
  change: (example: Example) => void
  place: number
  chosen: boolean
  choose: (file: File | undefined) => boolean
  tooLarge: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const part = partOf(example)
  const own = chosen || !!example.design
  const lines =
    part === 'products' || part === 'questions' || part === 'tips' ? part : null
  return (
    <>
      <label className="flex flex-col gap-[var(--space-2)]">
        <span className="gros-field-label">
          Your own email design (empty shows the drawn example)
        </span>
        <input
          ref={input}
          type="file"
          name={`design.${place}`}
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
      {own ? (
        <button
          type="button"
          onClick={() => {
            if (input.current) input.current.value = ''
            choose(undefined)
            change({ ...example, design: undefined })
          }}
          className="type-body-strong min-h-[44px] w-fit cursor-pointer text-[var(--forest)]"
        >
          Use the drawn example
        </button>
      ) : null}
      {/* Kept while a design shows, so the words come back with the drawing. */}
      <div className={own ? 'hidden' : 'flex flex-col gap-[var(--space-4)]'}>
        <Field
          label="Headline"
          maxLength={cardLimits.headline}
          value={example.title}
          onChange={(e) => change({ ...example, title: e.target.value })}
        />
        <Area
          label="Words under it"
          rows={2}
          maxLength={cardLimits.body}
          value={example.body}
          onChange={(body) => change({ ...example, body })}
        />
        <div className="grid gap-[var(--space-4)] md:grid-cols-2">
          <Field
            label="Button (empty shows none)"
            maxLength={cardLimits.button}
            value={example.button ?? ''}
            onChange={(e) => change({ ...example, button: e.target.value })}
          />
          <Select
            label="Color"
            value={example.ground}
            options={grounds}
            onChange={(ground) =>
              change({ ...example, ground: ground as SampleGround })
            }
          />
          <Select
            label="Also in the email"
            value={part}
            options={parts}
            onChange={(to) => change(withPart(example, to as Part))}
          />
          {example.picture ? (
            <Select
              label="Drawn product"
              value={example.picture.shape}
              options={shapes}
              onChange={(shape) =>
                change({
                  ...example,
                  picture: { ...example.picture, shape: shape as SampleShape }
                })
              }
            />
          ) : null}
        </div>
        {lines ? (
          <Area
            label="One on each line"
            rows={4}
            value={example[lines]!.join('\n')}
            onChange={(value) =>
              change({ ...example, [lines]: value.split('\n') })
            }
          />
        ) : null}
        {part === 'quote' ? (
          <Area
            label="The customer’s words"
            rows={2}
            maxLength={cardLimits.quote}
            value={example.quote ?? ''}
            onChange={(quote) => change({ ...example, quote })}
          />
        ) : null}
      </div>
    </>
  )
}

/** How long after the start a message goes out. */
function Wait({
  message,
  change
}: {
  message: CardMessage
  change: (message: CardMessage) => void
}) {
  const minutes = minutesOf(message)
  const [unit, setUnit] = useState<Unit>(
    minutes === 0 ? hour : minutes % day === 0 ? day : minutes % hour ? 1 : hour
  )
  const set = (amount: number, by: Unit) => {
    const total = Math.max(0, Math.round(amount || 0)) * by
    change({
      ...message,
      waitHours: Math.floor(total / hour),
      waitMinutes: total % hour
    })
  }
  const amount = Math.round(minutes / unit)
  return (
    <div className="grid gap-[var(--space-4)] md:grid-cols-2">
      <Field
        label="Goes out after (0 is right away)"
        type="number"
        min={0}
        value={String(amount)}
        onChange={(e) => set(Number(e.target.value), unit)}
      />
      <Select
        label="Counted in"
        value={String(unit)}
        options={units.map(([value, word]) => [String(value), word])}
        onChange={(value) => {
          const to = Number(value) as Unit
          setUnit(to)
          set(amount, to)
        }}
      />
    </div>
  )
}

function Part({
  title,
  children
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-[var(--space-4)]">
      <legend className="type-body-strong float-left mb-[var(--space-2)] w-full">
        {title}
      </legend>
      {children}
    </fieldset>
  )
}

function Select({
  label,
  value,
  options,
  onChange
}: {
  label: string
  value: string
  options: readonly (readonly [string, string])[]
  onChange: (value: string) => void
}) {
  return (
    <label className="flex flex-col gap-[var(--space-2)]">
      <span className="gros-field-label">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={inputClass}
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

function Area({
  label,
  rows,
  value,
  maxLength,
  onChange
}: {
  label: string
  rows: number
  value: string
  maxLength?: number
  onChange: (value: string) => void
}) {
  const id = useId()
  return (
    <div className="flex flex-col gap-[var(--space-2)]">
      <label htmlFor={id} className="gros-field-label">
        {label}
      </label>
      <textarea
        id={id}
        rows={rows}
        value={value}
        maxLength={maxLength}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          'gros-input w-full resize-y bg-[var(--mist)] py-[var(--space-3)] text-[var(--ink)] focus:bg-[var(--white)]'
        )}
        style={{ height: 'auto' }}
      />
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
        className="h-[20px] w-[20px] accent-[var(--forest)]"
      />
      {label}
    </label>
  )
}
