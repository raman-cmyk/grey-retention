import type { Route } from 'next'
import { ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { cn } from '@/lib/utils'
import { buildFlow } from './actions'
import type { BuiltFlow } from './built'
import { builtHref } from './message-link'
import type { DesignPack, PackEmail } from '@/features/design-packs/model'
import styles from './journey.module.css'
import { packPictures } from './pack-picks'
import type { Pack } from './packs'
import { MessageThumb } from './pack-screen'
import {
  channelNames,
  connectHref,
  designHref,
  flowHref,
  messageWords,
  setupHref,
  templatesHref
} from './parts'
import type { JourneyView } from './read'
import {
  templateGroups,
  templates,
  type FlowTemplate,
  type TemplateGroup
} from './templates'

export type TemplateNext =
  | { do: 'build'; request: string }
  | { do: 'open'; label: string; href: Route }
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
      ? { do: 'open', label: 'Open', href: builtHref(built.id) }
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
    return { do: 'open', label: 'See flow', href: flowHref(theirs.id) }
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

/** FLOW-105: every flow the owner can browse, and Build where GROS can. */
export function TemplatesScreen({
  group,
  pack,
  designs = null,
  example = null,
  next
}: {
  group: TemplateGroup | null
  pack: Pack | null
  /** The emails of the store's own design pack (PACK-001). */
  designs?: PackEmail[] | null
  /** Until the store chooses: the pack its flows are shown in. */
  example?: DesignPack | null
  next: (template: FlowTemplate) => TemplateNext
}) {
  const emails = designs ?? example?.emails ?? []
  const shown = group ? templates.filter((t) => t.group === group) : templates
  return (
    <>
      <nav
        aria-label="Kind of flow"
        className="flex flex-wrap gap-[var(--space-2)]"
      >
        {[[null, 'All'] as const, ...templateGroups].map(([key, name]) => (
          <Link
            key={name}
            href={
              key ? (`${templatesHref}?kind=${key}` as Route) : templatesHref
            }
            scroll={false}
            aria-current={key === group ? 'true' : undefined}
            className={cn(
              'gros-tab inline-flex items-center rounded-[var(--radius-pill)] text-[var(--ink)]',
              key === group ? 'bg-[var(--lime)]' : 'bg-[var(--white)]'
            )}
          >
            {name}
          </Link>
        ))}
      </nav>
      {pack || designs ? null : (
        <div className="flex flex-wrap items-center justify-between gap-[var(--space-4)] rounded-[var(--radius-lg)] bg-[var(--lime)] px-[var(--space-7)] py-[var(--space-5)] text-[var(--ink)]">
          <p className="type-body-strong">
            {example
              ? `These emails are from ${example.name}. Choose the pack that suits your brand`
              : 'Choose a design pack to see these flows in its look'}
          </p>
          <ButtonLink href={designHref} label="See design packs" size="row" />
        </div>
      )}
      <ul className={styles.cards}>
        {shown.map((template) => (
          <li key={template.key} className={styles.template}>
            <TemplateStrip template={template} pack={pack} emails={emails} />
            <div className="flex items-start justify-between gap-[var(--space-3)] px-1.5 pb-1">
              <div className="min-w-0">
                <h2 className="type-body-strong">{template.name}</h2>
                <p className="type-caption mt-0.5 text-[var(--stone)]">
                  {messageWords(template.messages.map((m) => m.channel))}
                </p>
              </div>
              <Next template={template} next={next(template)} />
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}

/** A template's messages in order, in the store's look, with their times. */
export function TemplateStrip({
  template,
  pack,
  emails
}: {
  template: FlowTemplate
  pack: Pack | null
  /** The emails of a real design pack; empty for a simple style. */
  emails: PackEmail[]
}) {
  const pictures = packPictures(template, emails)
  return (
    <ol className={styles.strip}>
      {template.messages.map((m, i) => (
        <li key={i}>
          <span aria-hidden className={styles.stripPicture}>
            <MessageThumb
              channel={m.channel}
              pack={pack}
              email={pictures[i]}
              tall={i % 2 === 0}
            />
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
          label="Build"
          size="row"
          spokenLabel={template.name}
          fields={{
            kind: template.kind,
            request: next.request,
            ...(template.texts ? { texts: 'on' } : {})
          }}
        />
      )
    case 'open':
      return (
        <ButtonLink
          href={next.href}
          label={next.label}
          kind="outline"
          size="row"
        />
      )
    default:
      return (
        <p className="type-caption flex h-[var(--control-sm)] shrink-0 items-center text-[var(--stone)]">
          {next.do === 'wait' ? next.why : 'Not ready yet'}
        </p>
      )
  }
}
