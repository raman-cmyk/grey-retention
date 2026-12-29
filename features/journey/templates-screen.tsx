import type { Route } from 'next'
import type { ReactNode } from 'react'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { buildFlow } from './actions'
import type { BuiltFlow } from './built'
import { builtHref } from './built-screen'
import { ExampleMessage } from './example-message'
import styles from './journey.module.css'
import {
  channelNames,
  connectHref,
  flowHref,
  messageWords,
  setupHref,
  templateHref,
  templatesHref
} from './parts'
import type { JourneyView } from './read'
import { recipes, sendsWhen } from './recipes'
import { templateGroups } from './template-groups'
import { templates, type FlowTemplate } from './templates'
import { TemplatesBrowser } from './templates-browser'

export type TemplateNext =
  | { do: 'build'; request: string }
  /** `have`: the store already has a flow that does this, in a few words. */
  | { do: 'open'; label: string; href: Route; have?: string }
  | { do: 'later' }
  /** GROS can make this one, but not here and now. */
  | { do: 'wait'; why: string }

/** The one thing an owner can do with a template right now. */
export function templateNext(
  template: FlowTemplate,
  {
    view,
    flows,
    buildOn,
    request
  }: {
    view: JourneyView
    flows: BuiltFlow[]
    /** GROS's own switch for building flows. */
    buildOn: boolean
    /** A fresh key for the owner's Build click; null for anyone else. */
    request: string | null
  }
): TemplateNext {
  const built = flows.find((f) => f.kind === template.kind)
  // A store has one flow of a kind: with texts or without (FLOW-115).
  if (built)
    return !!built.withTexts === template.texts
      ? {
          do: 'open',
          label: 'Open your flow',
          href: builtHref(built.id),
          have: 'You made this one'
        }
      : {
          do: 'wait',
          why: built.withTexts ? 'Built with texts' : 'Built with emails only'
        }
  if (view.state === 'not_connected')
    return { do: 'open', label: 'Connect Klaviyo', href: connectHref }
  // The page itself says what is wrong and what to do.
  if (view.state !== 'ready') return { do: 'wait', why: 'Not available' }
  const slot = view.journey.stages
    .flatMap((s) => s.slots)
    .find((s) => s.key === template.slot)
  // The journey shows subscribers only for a store that has them.
  if (!slot) return { do: 'wait', why: 'For stores with subscriptions' }
  const theirs = slot.flows[0] ?? slot.beside[0]
  if (theirs)
    return {
      do: 'open',
      label: 'Open your flow',
      href: flowHref(theirs.id),
      have: 'You have this flow'
    }
  if (slot.state === 'missing')
    return {
      do: 'open',
      label: 'Connect',
      href: `${setupHref}?signal=${slot.signal}` as Route
    }
  if (!buildOn) return { do: 'later' }
  if (!request) return { do: 'wait', why: 'The owner can build it' }
  return view.journey.complete
    ? { do: 'build', request }
    : { do: 'wait', why: 'Some flows could not be read' }
}

/**
 * FLOW-LIB-001: GROS's own library of flows. The examples belong to no brand:
 * a store's emails, or those of a design pack, never show here.
 */
export function TemplatesScreen({
  head,
  problem = null,
  next
}: {
  head: ReactNode
  problem?: ReactNode
  next: (template: FlowTemplate) => TemplateNext
}) {
  return (
    <TemplatesBrowser
      head={head}
      problem={problem}
      cards={templates.map((template) => ({
        key: template.key,
        group: template.group,
        words: searchWords(template),
        card: <Card template={template} next={next(template)} />
      }))}
    />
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

function Card({
  template,
  next
}: {
  template: FlowTemplate
  next: TemplateNext
}) {
  return (
    <>
      <TemplateStrip template={template} />
      <div className="flex items-start justify-between gap-[var(--space-3)] px-1.5 pb-1">
        <div className="min-w-0">
          <h2 className="type-body-strong">{template.name}</h2>
          <p className="type-caption mt-0.5 text-[var(--stone)]">
            {[
              messageWords(template.messages.map((m) => m.channel)),
              next.do === 'open' && next.have
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <ButtonLink
          href={templateHref(template.key)}
          label="See template"
          spoken={`See template: ${template.name}`}
          kind="outline"
          size="row"
        />
      </div>
    </>
  )
}

/** A template's messages in order, small, with their times. */
function TemplateStrip({ template }: { template: FlowTemplate }) {
  return (
    <ol className={styles.strip} data-many={template.messages.length > 3}>
      {template.messages.map((m, i) => (
        <li key={i}>
          <span aria-hidden className={styles.stripPicture}>
            <span className={styles.small} data-text={m.channel === 'text'}>
              <ExampleMessage message={m} />
            </span>
          </span>
          <span className="type-caption whitespace-nowrap text-[var(--stone)]">
            <span className="sr-only">{channelNames[m.channel]}, </span>
            {m.at}
          </span>
        </li>
      ))}
    </ol>
  )
}

/** One template: every message to read, and the way to make it one's own. */
export function TemplateScreen({
  template,
  next
}: {
  template: FlowTemplate
  next: TemplateNext
}) {
  const { stopWords } = recipes[template.kind]
  return (
    <ActionAnswers first>
      <div className="flex flex-wrap items-center justify-between gap-[var(--space-4)]">
        <div className="flex min-w-0 items-center gap-[var(--space-4)]">
          <ButtonLink
            href={`${templatesHref}?kind=${template.group}` as Route}
            label="Back"
            kind="outline"
            size="row"
          />
          <div className="min-w-0">
            <h1 className="type-title break-words">{template.name}</h1>
            <p className="type-body text-[var(--stone)]">
              {`Starts when ${sendsWhen(template.kind)}.`}
              {stopWords ? ` Stops when ${stopWords}.` : null}
            </p>
          </div>
        </div>
        <Next template={template} next={next} />
      </div>
      <p className="type-body text-[var(--ink)]">
        These are examples. GROS writes and designs each one for your store,
        with your products, logo and design pack
      </p>
      <ol className={styles.messages}>
        {template.messages.map((m, i) => (
          <li key={i}>
            <div>
              <p className="type-caption text-[var(--stone)]">
                {channelNames[m.channel]} · {m.at}
              </p>
              <h2 className="type-heading">{m.title}</h2>
              <p className="type-body mt-0.5 text-[var(--stone)]">{m.goal}</p>
            </div>
            <div className={styles.stage320}>
              <ExampleMessage message={m} />
            </div>
          </li>
        ))}
      </ol>
    </ActionAnswers>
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
      return (
        <div className="flex items-center gap-[var(--space-4)]">
          {next.have ? (
            <p className="type-body text-[var(--stone)]">{next.have}</p>
          ) : null}
          <ButtonLink href={next.href} label={next.label} />
        </div>
      )
    default:
      return (
        <p className="type-body shrink-0 text-[var(--stone)]">
          {next.do === 'wait' ? next.why : 'Not ready yet'}
        </p>
      )
  }
}
