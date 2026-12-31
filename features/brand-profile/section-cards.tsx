'use client'

import {
  useActionState,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { Check, X } from 'lucide-react'
import Link from 'next/link'
import { useFormStatus } from 'react-dom'
import { buttonClasses } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import { toneScales, type Tone } from '@/features/brand-tone/tone'
import { UndoButton, useUndone } from '@/features/brand-undo/button'
import { undoOf, type Undoable } from '@/features/brand-undo/undoable'
import { useHydrated } from '@/components/ui/use-hydrated'
import { cn } from '@/lib/utils'
import { redoBrandSection, saveBrandSection } from './actions'
import {
  fieldText,
  hasFacts,
  sections,
  type FieldSpec,
  type SectionKey,
  type Term
} from './sections'
import type { SectionView } from './view'

/**
 * Voice (UI-BRAND-6): the owner's own words. Brand identity and Tone of
 * voice hold what the agents read, so they come first; the four note
 * sections the agents do not read sit closed below. A card shows only what
 * is filled in; Edit opens its form in place, with the fields the agents
 * read on top and the notes closed under them (still sent, so a save never
 * loses one). Same server actions as before: `saveBrandSection` with the
 * section's revision (and the brand's on the two fact cards), and
 * `redoBrandSection` where the sample writer is on.
 */
type Section = (typeof sections)[number]
type Answer = { error?: string; message?: string }

const box =
  'type-body w-full rounded-[var(--radius-md)] border-2 border-transparent bg-[var(--mist)] px-[var(--space-4)] py-[var(--space-3)] text-[var(--ink)] focus:border-[var(--forest)] focus:bg-[var(--white)] focus:outline-none'

const asText = (value: unknown) => (typeof value === 'string' ? value : '')
const asList = (value: unknown) =>
  Array.isArray(value) ? (value as (string | Term)[]) : []
const lines = (value: string) =>
  value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

/** A field's saved value: brand facts from the brand, notes from the section. */
function valueOf(field: FieldSpec, view: SectionView) {
  return field.fact ? (view.facts?.[field.fact] ?? '') : view.content[field.key]
}

/** The words of a saved value, one item per line (never invented). */
export function valueLines(field: FieldSpec, value: unknown): string[] {
  if (field.key === 'do' || field.key === 'dont') return lines(asText(value))
  if (field.kind === 'text' || field.kind === 'long') {
    const t = asText(value).trim()
    return t ? [t] : []
  }
  return asList(value).map((item) =>
    typeof item === 'string'
      ? field.key === 'signature_phrases'
        ? `“${item}”`
        : item
      : item.definition
        ? `${item.term} — ${item.definition}`
        : item.term
  )
}

function FieldValue({ field, view }: { field: FieldSpec; view: SectionView }) {
  const shown = valueLines(field, valueOf(field, view))
  return (
    <>
      <dt className="type-label pt-[2px] text-[var(--stone)]">{field.label}</dt>
      <dd className="min-w-0">
        {shown.length === 0 ? (
          <p className="type-body text-[var(--stone)]">Not written yet</p>
        ) : shown.length === 1 && field.kind !== 'list' ? (
          <p className="type-body break-words whitespace-pre-wrap">
            {shown[0]}
          </p>
        ) : (
          <ul className="flex flex-col gap-[var(--space-1)]">
            {shown.map((line, i) => (
              <li key={i} className="type-body break-words">
                {line}
              </li>
            ))}
          </ul>
        )}
      </dd>
    </>
  )
}

/**
 * Tone of voice, read at a glance: the traits as chips, then what to do and
 * what never to do side by side, one rule per line.
 */
function ToneRead({
  section,
  view,
  tone
}: {
  section: Section
  view: SectionView
  tone: Tone
}) {
  const lines = (key: string) => {
    const field = section.fields.find((f) => f.key === key)
    return field ? valueLines(field, valueOf(field, view)) : []
  }
  const traits = section.fields.flatMap((f) => {
    // A slider he set says it better than an old note.
    if (f.fact || tone[f.key as keyof Tone]) return []
    const [value] = valueLines(f, valueOf(f, view))
    return value ? [{ label: f.label, value }] : []
  })
  const side = (key: 'do' | 'dont') => {
    const good = key === 'do'
    const rules = lines(key)
    const Icon = good ? Check : X
    return (
      <div
        className={cn(
          'flex min-w-0 flex-col gap-[var(--space-3)] rounded-[var(--radius-md)] p-[var(--space-5)]',
          good ? 'bg-[var(--lime-soft)]' : 'bg-[var(--signal-soft)]'
        )}
      >
        <dt
          className={cn(
            'type-label',
            good ? 'text-[var(--forest)]' : 'text-[var(--signal-ink)]'
          )}
        >
          {good ? 'Do' : 'Don’t'}
        </dt>
        <dd className="min-w-0">
          {rules.length ? (
            <ul className="flex flex-col gap-[var(--space-3)]">
              {rules.map((rule, i) => (
                <li key={i} className="flex items-start gap-[var(--space-3)]">
                  <Icon
                    aria-hidden
                    className={cn(
                      'mt-[3px] size-[18px] shrink-0',
                      good ? 'text-[var(--forest)]' : 'text-[var(--signal-ink)]'
                    )}
                  />
                  <span className="type-body-strong min-w-0 break-words">
                    {rule}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="type-body">Not written yet</p>
          )}
        </dd>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-[var(--space-5)]">
      {traits.length ? (
        <ul aria-label="Traits" className="flex flex-wrap gap-[var(--space-2)]">
          {traits.map((t) => (
            <li
              key={t.label}
              className="type-body rounded-[var(--radius-pill)] bg-[var(--mist)] px-[var(--space-4)] py-[var(--space-2)]"
            >
              <span className="text-[var(--stone)]">{t.label} </span>
              <span className="font-semibold">{t.value}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <dl className="grid grid-cols-2 gap-[var(--space-5)] max-md:grid-cols-1">
        {side('do')}
        {side('dont')}
      </dl>
    </div>
  )
}

function ReadView({
  section,
  view,
  tone
}: {
  section: Section
  view: SectionView
  tone: Tone
}) {
  if (section.key === 'tone')
    return <ToneRead section={section} view={view} tone={tone} />
  // What the agents read always shows, even empty; an empty note does not.
  const shown = [
    ...section.fields.filter((f) => f.fact),
    ...section.fields.filter(
      (f) => !f.fact && valueLines(f, valueOf(f, view)).length
    )
  ]
  if (!shown.length)
    return <p className="type-body text-[var(--stone)]">Nothing written yet.</p>
  // The Brand page's one grid: label on the left, value beside it.
  return (
    <dl className="grid grid-cols-[200px_minmax(0,1fr)] gap-x-[var(--space-8)] gap-y-[var(--space-5)]">
      {shown.map((field) => (
        <FieldValue key={field.key} field={field} view={view} />
      ))}
    </dl>
  )
}

function help(field: FieldSpec) {
  if (field.key === 'do' || field.key === 'dont') return 'One rule per line.'
  if (field.kind === 'list') return 'One per line, up to 15.'
  if (field.kind === 'terms')
    return 'One per line: term — what it means (you can type -- for the dash).'
  return null
}

/** A form button that keeps its words and waits for the page's JavaScript. */
function Submit({
  label,
  spoken,
  kind = 'main'
}: {
  label: string
  spoken?: string
  kind?: 'main' | 'quiet'
}) {
  const { pending } = useFormStatus()
  const hydrated = useHydrated()
  return (
    <button
      type="submit"
      disabled={pending || !hydrated}
      aria-busy={pending}
      aria-label={spoken}
      className={buttonClasses(kind, kind === 'quiet' ? 'row' : 'app')}
    >
      {label}
    </button>
  )
}

/** One field of the form, with its help and (where AI can write) its lock. */
function FieldBox({
  section,
  field,
  view,
  autoFocus,
  lock
}: {
  section: Section
  field: FieldSpec
  view: SectionView
  autoFocus: boolean
  /** Whether the owner's wording is kept; null: no lock is offered. */
  lock: boolean | null
}) {
  const id = `${section.key}-${field.key}`
  const value = fieldText(field, valueOf(field, view))
  const helpText = help(field)
  return (
    <div
      className={cn(
        'flex min-w-0 flex-col gap-[var(--space-2)]',
        field.kind !== 'text' && 'sm:col-span-2'
      )}
    >
      {field.kind === 'text' ? (
        <Field
          id={id}
          label={field.label}
          name={field.key}
          defaultValue={value}
          maxLength={field.max}
          autoFocus={autoFocus}
        />
      ) : (
        <>
          <label htmlFor={id} className="gros-field-label text-[var(--ink)]">
            {field.label}
          </label>
          <textarea
            id={id}
            name={field.key}
            autoFocus={autoFocus}
            className={box}
            rows={field.kind === 'long' && !field.fact ? 3 : 4}
            maxLength={field.kind === 'long' ? field.max : undefined}
            defaultValue={value}
            aria-describedby={helpText ? `${id}-help` : undefined}
          />
        </>
      )}
      {helpText ? (
        <p id={`${id}-help`} className="type-caption text-[var(--stone)]">
          {helpText}
        </p>
      ) : null}
      {lock === null ? null : (
        <label className="type-caption flex min-h-[var(--control-sm)] items-center gap-[var(--space-2)] text-[var(--stone)]">
          <input
            type="checkbox"
            name="lock"
            value={field.key}
            defaultChecked={lock}
            className="size-5 accent-[var(--forest)]"
          />
          Keep my wording (AI won’t change {field.label.toLowerCase()})
        </label>
      )}
    </div>
  )
}

function EditView({
  section,
  view,
  assistant,
  canRedo,
  onSaved,
  onCancel
}: {
  section: Section
  view: SectionView
  assistant: string
  canRedo: boolean
  onSaved: (message: string) => void
  onCancel: () => void
}) {
  const [state, dispatch, pending] = useActionState<Answer, FormData>(
    saveBrandSection,
    {}
  )
  useEffect(() => {
    if (state.message) onSaved(state.message)
  }, [state, onSaved])
  const errorId = useId()
  const locked = new Set(view.locked)
  const read = section.fields.filter((f) => f.fact)
  // The sliders took over these three; what was written stays saved.
  const slider = (f: FieldSpec) =>
    section.key === 'tone' && toneScales.some((s) => s.key === f.key)
  const notes = section.fields.filter((f) => !f.fact && !slider(f))
  const facts = read.length > 0
  // The version he opened: a change made meanwhile is refused, not replaced.
  const [opened] = useState(view)
  const boxOf = (field: FieldSpec, index: number) => (
    <FieldBox
      key={field.key}
      section={section}
      field={field}
      view={view}
      autoFocus={index === 0}
      lock={canRedo && !field.fact ? locked.has(field.key) : null}
    />
  )
  return (
    <form
      action={dispatch}
      aria-busy={pending}
      aria-describedby={state.error ? errorId : undefined}
      className="flex flex-col gap-[var(--space-5)]"
      // Keep what the owner typed if the save is refused.
      onReset={(event) => event.preventDefault()}
    >
      <input type="hidden" name="section" value={section.key} />
      <input type="hidden" name="revision" value={opened.revision} />
      {facts ? (
        <input
          type="hidden"
          name="brand_revision"
          value={opened.brandRevision}
        />
      ) : null}
      {section.fields.filter(slider).map((field) => (
        <input
          key={field.key}
          type="hidden"
          name={field.key}
          value={fieldText(field, valueOf(field, opened))}
        />
      ))}
      {/* A lock without its own box stays: nothing here can change it. */}
      {opened.locked
        .filter(
          (key) =>
            !canRedo || section.fields.some((f) => f.key === key && slider(f))
        )
        .map((key) => (
          <input key={key} type="hidden" name="lock" value={key} />
        ))}
      <div className="grid gap-[var(--space-5)] sm:grid-cols-2">
        {(facts ? read : notes).map(boxOf)}
      </div>
      {facts ? (
        <details>
          <summary className="type-body-strong cursor-pointer text-[var(--forest)] underline">
            More notes
          </summary>
          <p className="type-caption mt-[var(--space-2)] text-[var(--stone)]">
            {assistant} does not read these.
          </p>
          <div className="mt-[var(--space-4)] grid gap-[var(--space-5)] sm:grid-cols-2">
            {notes.map((field) => boxOf(field, -1))}
          </div>
        </details>
      ) : null}
      <div className="flex flex-wrap items-center gap-[var(--space-3)]">
        <Submit label={`Save ${section.title.toLowerCase()}`} />
        <button
          type="button"
          onClick={onCancel}
          className={buttonClasses('quiet')}
        >
          Cancel
        </button>
      </div>
      <p
        id={errorId}
        aria-live="polite"
        className="type-caption text-[var(--signal-ink)] empty:hidden"
      >
        {pending ? '' : (state.error ?? '')}
      </p>
    </form>
  )
}

function SectionCard({
  section,
  view,
  owner,
  assistant,
  products,
  canRedo,
  startOpen,
  tone,
  change
}: {
  section: Section
  view: SectionView
  owner: boolean
  assistant: string
  products: { title: string }[]
  canRedo: boolean
  startOpen: boolean
  tone: Tone
  /** His latest change here, while it can be undone. */
  change: Undoable | null
}) {
  const [editing, setEditing] = useState(owner && startOpen)
  const [notice, setNotice] = useState<string | null>(null)
  // "Saved." is not true any more once it is undone.
  const undone = useUndone(change)
  const [told, setTold] = useState(undone)
  if (told !== undone) {
    setTold(undone)
    setNotice(null)
  }
  const [redo, dispatchRedo, redoing] = useActionState<Answer, FormData>(
    redoBrandSection,
    {}
  )
  const returnFocus = useRef(false)
  // Stable, so EditView's effect runs once per save result.
  const close = useCallback((message: string | null) => {
    setNotice(message)
    setEditing(false)
    returnFocus.current = true
  }, [])
  // Back to the Edit button once it is on screen again, so keyboard users
  // keep their place after Save or Cancel.
  useEffect(() => {
    if (editing || !returnFocus.current) return
    returnFocus.current = false
    document.getElementById(`edit-${section.key}`)?.focus()
  }, [editing, section.key])
  const message = redoing ? null : (notice ?? redo.error ?? redo.message)
  const isError = !notice && Boolean(redo.error)
  return (
    <div id={section.key} className="scroll-mt-[var(--space-6)]">
      <Card label={section.title}>
        <div className="flex flex-col gap-[var(--space-5)]">
          <div className="flex flex-wrap items-start justify-between gap-[var(--space-3)]">
            <div className="flex min-w-0 flex-col gap-[var(--space-1)]">
              <h2 className="type-heading">{section.title}</h2>
              {view.sample ? (
                <p className="type-caption text-[var(--stone)]">
                  Has sample text (not real AI): replace it with your own words
                </p>
              ) : null}
            </div>
            {owner && !editing ? (
              <div className="flex flex-wrap items-start gap-[var(--space-2)]">
                <UndoButton change={change} of={section.title} />
                <button
                  id={`edit-${section.key}`}
                  type="button"
                  aria-label={`Edit ${section.title}`}
                  onClick={() => {
                    setNotice(null)
                    setEditing(true)
                  }}
                  className={buttonClasses('outline', 'row')}
                >
                  Edit
                </button>
                {canRedo ? (
                  <form action={dispatchRedo} onSubmit={() => setNotice(null)}>
                    <input type="hidden" name="section" value={section.key} />
                    <input
                      type="hidden"
                      name="revision"
                      value={view.revision}
                    />
                    <Submit
                      label="Redo with AI"
                      spoken={`Redo with AI: ${section.title}`}
                      kind="quiet"
                    />
                  </form>
                ) : null}
              </div>
            ) : null}
          </div>
          <p
            aria-live="polite"
            className={cn(
              'type-body empty:hidden',
              isError ? 'text-[var(--signal-ink)]' : 'text-[var(--ink)]'
            )}
          >
            {editing ? '' : (message ?? '')}
          </p>
          {section.key === 'products' ? (
            <ProductTitles products={products} />
          ) : null}
          {editing ? (
            <EditView
              section={section}
              view={view}
              assistant={assistant}
              canRedo={canRedo}
              onSaved={close}
              onCancel={() => close(null)}
            />
          ) : (
            <ReadView section={section} view={view} tone={tone} />
          )}
        </div>
      </Card>
    </div>
  )
}

/** The catalog's titles on the Products section, or how to add them. */
function ProductTitles({ products }: { products: { title: string }[] }) {
  if (!products.length)
    return (
      <div className="flex flex-col gap-[var(--space-1)] rounded-[var(--radius-md)] bg-[var(--mist)] px-[var(--space-4)] py-[var(--space-3)]">
        <p className="type-body-strong">No products yet</p>
        <p className="type-body">
          Products come from Klaviyo by themselves once it is connected. See{' '}
          <Link href="/brand/products" className="font-semibold underline">
            Products
          </Link>
          .
        </p>
      </div>
    )
  return (
    <ul
      aria-label="Products in your catalog"
      className="flex flex-wrap gap-[var(--space-2)]"
    >
      {products.slice(0, 12).map((p, i) => (
        <li
          key={i}
          className="type-caption rounded-[var(--radius-md)] bg-[var(--mist)] px-[var(--space-3)] py-[var(--space-2)]"
        >
          {p.title}
        </li>
      ))}
      {products.length > 12 ? (
        <li className="type-caption px-[var(--space-3)] py-[var(--space-2)] text-[var(--stone)]">
          and {products.length - 12} more
        </li>
      ) : null}
    </ul>
  )
}

/** What the agents read first, then `children`, then the notes, closed. */
export function ProfileSections({
  views,
  owner,
  products,
  assistant,
  canRedo = false,
  startEditing = null,
  only,
  tone,
  undo = [],
  children
}: {
  views: SectionView[]
  owner: boolean
  products: { title: string }[]
  assistant: string
  /** The writer behind Redo with AI is switched on. */
  canRedo?: boolean
  /** The card already open to edit. */
  startEditing?: SectionKey | null
  /** `identity`: that card and `children` alone; `voice`: all the others. */
  only?: 'identity' | 'voice'
  /** The tone sliders: what they say is not repeated here. */
  tone: Tone
  /** What he can undo. */
  undo?: readonly Undoable[]
  children?: ReactNode
}) {
  const byKey = new Map(views.map((v) => [v.section, v]))
  const card = (section: Section) => {
    const view = byKey.get(section.key)
    return view ? (
      <SectionCard
        key={section.key}
        section={section}
        view={view}
        owner={owner}
        assistant={assistant}
        products={products}
        canRedo={canRedo}
        startOpen={startEditing === section.key}
        tone={tone}
        change={undoOf(undo, 'section', section.key)}
      />
    ) : null
  }
  const read = sections.filter(
    (s) =>
      hasFacts(s.key) &&
      (!only || (only === 'identity') === (s.key === 'identity'))
  )
  const notes = sections.filter((s) => !hasFacts(s.key))
  if (only === 'identity')
    return (
      <>
        {read.map(card)}
        {children}
      </>
    )
  return (
    <>
      {read.map(card)}
      {children}
      <details open={notes.some((s) => s.key === startEditing)}>
        <summary className="type-body-strong cursor-pointer px-[var(--space-2)] py-[var(--space-3)]">
          Notes for your team
          <span className="type-body text-[var(--stone)]">
            {' '}
            · {assistant} does not read these
          </span>
        </summary>
        <div className="mt-[var(--space-3)] flex flex-col gap-[var(--space-5)]">
          {notes.map(card)}
        </div>
      </details>
    </>
  )
}
