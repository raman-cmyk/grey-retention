import type { Route } from 'next'
import { ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { cn } from '@/lib/utils'
import { buildFlow } from './actions'
import type { BuiltFlow } from './built'
import { builtHref } from './built-screen'
import styles from './journey.module.css'
import type { Pack } from './packs'
import { MessageThumb } from './pack-screen'
import {
  channelNames,
  connectHref,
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
  if (!template.kind) return { do: 'later' }
  const built = flows.find((f) => f.kind === template.kind)
  if (built) return { do: 'open', label: 'Open', href: builtHref(built.id) }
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
  next
}: {
  group: TemplateGroup | null
  pack: Pack | null
  next: (template: FlowTemplate) => TemplateNext
}) {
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
      <ul className={styles.cards}>
        {shown.map((template) => (
          <li key={template.key} className={styles.template}>
            <ol className={styles.strip}>
              {template.messages.map((m, i) => (
                <li key={i}>
                  <span aria-hidden className={styles.stripPicture}>
                    <MessageThumb
                      channel={m.channel}
                      pack={pack}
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
          fields={{ kind: template.kind!, request: next.request }}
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
