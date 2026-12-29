'use client'

import { ArrowLeft, Search, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { cn } from '@/lib/utils'
import { buildFlow } from './actions'
import { ExampleMessage } from './example-message'
import styles from './journey.module.css'
import modal from './templates-modal.module.css'
import { channelNames, messageWords } from './parts'
import { recipes, sendsWhen } from './recipes'
import { templateGroups, type TemplateGroup } from './template-groups'
import type { TemplateNext } from './template-next'
import { templateOf, templates, type FlowTemplate } from './templates'

const kinds = [[null, 'All'] as const, ...templateGroups]

/**
 * FLOW-ONE-001: Add new flow. GROS's own library of flows (FLOW-LIB-001) in a
 * window over Flows: the examples belong to no brand. Its title, Close and
 * its one main button never scroll away (UI-MODAL-001).
 */
export function TemplatesModal({
  chosen,
  next,
  notes = {},
  choose,
  close
}: {
  /** The template that is open; anything else shows all of them. */
  chosen: string
  next: Record<string, TemplateNext>
  /** What the owner should know before building it, by template. */
  notes?: Record<string, string>
  /** Opens one template; null goes back to all. */
  choose: (key: string | null) => void
  close: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [search, setSearch] = useState('')
  const [kind, setKind] = useState<TemplateGroup | null>(null)
  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])
  const template = templateOf(chosen)
  // The button that was clicked is gone in the next view: go to its title.
  const title = useRef<HTMLHeadingElement>(null)
  const was = useRef(template?.key)
  useEffect(() => {
    if (was.current === template?.key) return
    was.current = template?.key
    title.current?.focus()
  }, [template?.key])
  // Closed by the browser, the focus returns to where it was opened from.
  const shut = () => ref.current?.close()
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const group = words.length ? null : kind
  // A search looks through every kind.
  const shown = templates.filter((t) =>
    words.length
      ? words.every((word) => searchWords(t).includes(word))
      : !group || t.group === group
  )
  return (
    <dialog
      ref={ref}
      aria-label="Add new flow"
      className={modal.dialog}
      onClose={close}
      onClick={(event) => {
        if (event.target === event.currentTarget) shut()
      }}
    >
      <div className={modal.window}>
        <header className={modal.head}>
          <div className="flex min-w-0 items-center gap-[var(--space-3)]">
            {template ? (
              <button
                type="button"
                aria-label="Back to templates"
                onClick={() => choose(null)}
                className={modal.round}
              >
                <ArrowLeft aria-hidden size={20} strokeWidth={2} />
              </button>
            ) : null}
            <h2
              ref={title}
              tabIndex={-1}
              className="type-title min-w-0 outline-none"
            >
              {template?.name ?? 'Add new flow'}
            </h2>
          </div>
          <div className="flex items-center gap-[var(--space-3)]">
            {template ? null : (
              <label className={cn(styles.search, modal.find)}>
                <Search aria-hidden size={20} strokeWidth={2} />
                <input
                  type="search"
                  aria-label="Search templates"
                  placeholder="Search templates"
                  maxLength={100}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  className="type-body"
                />
              </label>
            )}
            <button
              type="button"
              aria-label="Close"
              onClick={shut}
              className={modal.round}
            >
              <X aria-hidden size={20} strokeWidth={2} />
            </button>
          </div>
        </header>
        {template ? (
          <One
            key={template.key}
            template={template}
            next={next[template.key] ?? { do: 'later' }}
            note={notes[template.key]}
          />
        ) : (
          <div className={modal.library}>
            <div role="group" aria-label="Kind of flow" className={modal.kinds}>
              {kinds.map(([key, name]) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={key === group}
                  onClick={() => {
                    setSearch('')
                    setKind(key)
                  }}
                  className={cn(
                    'type-body',
                    key === group && 'font-semibold',
                    modal.kind
                  )}
                >
                  {name}
                </button>
              ))}
            </div>
            <div className={modal.scroll}>
              <p
                role="status"
                className={shown.length ? 'sr-only' : 'type-body'}
              >
                {shown.length
                  ? words.length
                    ? `${shown.length} found`
                    : ''
                  : `No template matches “${search.trim()}”`}
              </p>
              <ul className={modal.cards}>
                {shown.map((t) => (
                  <li key={t.key}>
                    <Card
                      template={t}
                      next={next[t.key]}
                      open={() => choose(t.key)}
                    />
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>
    </dialog>
  )
}

/** What a search looks in: the name, the kind and what each message says. */
export const searchWords = (template: FlowTemplate) =>
  [
    template.name,
    recipes[template.kind].name,
    templateGroups.find(([key]) => key === template.group)?.[1],
    ...template.messages.flatMap((m) =>
      m.channel === 'text'
        ? ['text sms', m.title, m.words]
        : ['email', m.title, m.email.title, m.email.body]
    )
  ]
    .join(' ')
    .toLowerCase()

/** A template: its messages in order, small, with their times. */
function Card({
  template,
  next,
  open
}: {
  template: FlowTemplate
  next: TemplateNext | undefined
  open: () => void
}) {
  return (
    <button
      type="button"
      onClick={open}
      aria-label={`See template: ${template.name}`}
      className={modal.card}
    >
      <span
        aria-hidden
        className={modal.strip}
        data-many={template.messages.length > 3}
      >
        {template.messages.map((m, i) => (
          <span key={i} className={modal.stripOne}>
            <span className={styles.small} data-text={m.channel === 'text'}>
              <ExampleMessage message={m} />
            </span>
            <span className="type-caption whitespace-nowrap text-[var(--stone)]">
              {m.at}
            </span>
          </span>
        ))}
      </span>
      <span className="px-1">
        <span className="type-body-strong block">{template.name}</span>
        <span className="type-caption mt-0.5 block text-[var(--stone)]">
          {[
            messageWords(template.messages.map((m) => m.channel)),
            next?.do === 'open' && next.have
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </span>
    </button>
  )
}

/** One template: every message to read, and the way to make it one's own. */
function One({
  template,
  next,
  note
}: {
  template: FlowTemplate
  next: TemplateNext
  note?: string
}) {
  const { stopWords } = recipes[template.kind]
  return (
    <>
      <p className={cn(modal.line, 'type-body text-[var(--stone)]')}>
        {`Starts when ${sendsWhen(template.kind)}.`}
        {stopWords ? ` Stops when ${stopWords}.` : null}
      </p>
      <div className={modal.stage} tabIndex={0}>
        <ol>
          {template.messages.map((m, i) => (
            <li key={i}>
              <div>
                <p className="type-caption text-[var(--stone)]">
                  {channelNames[m.channel]} · {m.at}
                </p>
                <h3 className="type-body-strong">{m.title}</h3>
              </div>
              <ExampleMessage message={m} />
            </li>
          ))}
        </ol>
      </div>
      <footer className={modal.foot}>
        <ActionAnswers first>
          <div className="flex items-center justify-between gap-[var(--space-5)]">
            <p className="type-body min-w-0">
              {note ??
                (next.do === 'open' && next.have
                  ? next.have
                  : 'Only an example. GROS writes and designs yours in your design pack')}
            </p>
            <Next template={template} next={next} />
          </div>
        </ActionAnswers>
      </footer>
    </>
  )
}

function Next({
  template,
  next
}: {
  template: FlowTemplate
  next: TemplateNext
}) {
  switch (next.do) {
    case 'build':
      return (
        <ActionButton
          action={buildFlow}
          label="Use this template"
          spokenLabel={`Use this template: ${template.name}`}
          fields={{
            kind: template.kind,
            request: next.request,
            ...(template.texts ? { texts: 'on' } : {})
          }}
        />
      )
    case 'open':
      return <ButtonLink href={next.href} label={next.label} />
    default:
      return (
        <p className="type-body shrink-0 text-[var(--stone)]">
          {next.do === 'wait' ? next.why : 'Not ready yet'}
        </p>
      )
  }
}
