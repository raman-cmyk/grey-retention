import type { ReactNode } from 'react'
import { ActionAnswers } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { AppPage, defaultAssistant } from '@/components/gros/nav'
import { ErrorState } from '@/components/gros/states'
import { Status } from '@/components/gros/status'
import { AutopilotChat } from '@/features/autopilot/screen'
import { autopilotContext, type AutopilotView } from '@/features/autopilot/view'
import { GrosButton } from './gros-button'
import { Conversation } from './conversation'
import type { AskView, ChatProposal } from './read-model'

export function AskScreen({
  view,
  assistant = defaultAssistant,
  brandNote = null,
  draft
}: {
  view: AskView
  assistant?: string
  brandNote?: ReactNode
  /** A question filled in from another screen, for a new chat only. */
  draft?: string
}) {
  return (
    <AppPage current="ask" title={`Ask ${assistant}`} assistant={assistant}>
      <AskContent
        view={view}
        assistant={assistant}
        brandNote={brandNote}
        draft={draft}
      />
    </AppPage>
  )
}

/** The same conversation and proposal controls on Home and the chat route. */
export function AskContent({
  view,
  assistant = defaultAssistant,
  brandNote = null,
  home = false,
  draft,
  autopilot = null
}: {
  view: AskView
  assistant?: string
  brandNote?: ReactNode
  home?: boolean
  draft?: string
  /** AUTOPILOT-001: the store is on Autopilot, and this is its chat. */
  autopilot?: AutopilotView | null
}) {
  return (
    <>
      {view.kind === 'unread' ? (
        <ErrorState
          title="Chats did not open"
          reason={view.reason}
          action={
            <ButtonLink href={home ? '/home' : '/gros'} label="Try again" />
          }
        />
      ) : (
        <>
          {brandNote}
          <Conversation
            key={view.open?.id ?? (view.missing ? 'missing' : 'new')}
            home={home}
            view={view}
            assistant={assistant}
            draft={view.open ? undefined : draft}
            {...(autopilot
              ? {
                  intro: <AutopilotChat view={autopilot} />,
                  context: autopilotContext(autopilot)
                }
              : {})}
            proposals={
              view.open?.proposals.length ? (
                <ProposalsCard proposals={view.open.proposals} />
              ) : null
            }
          />
        </>
      )}
    </>
  )
}

/**
 * What Confirm change asks first, for a change that reaches Klaviyo: the
 * owner's yes records the request; it is not Klaviyo's answer.
 */
const confirmWords: Partial<Record<string, string>> = {
  schedule:
    'Schedule this email? GROS records the request; Klaviyo still has to accept it.',
  cancel:
    'Cancel this email? GROS records the cancellation; Klaviyo still has to accept it.'
}

/**
 * The chat's exact proposals, newest first. Only the member who asked can
 * confirm or reject one, while it is pending (15 minutes); the command
 * checks the exact change and every campaign version again.
 */
export function ProposalsCard({
  proposals
}: {
  proposals: readonly ChatProposal[]
}) {
  const first = proposals.find((p) => p.canDecide)?.id
  return (
    <Card label="Proposals">
      <div className="flex flex-col gap-[var(--space-5)]">
        <ActionAnswers>
          <h2 className="type-heading">Proposals</h2>
          <ul
            aria-label="Proposals"
            className="flex flex-col gap-[var(--space-3)]"
          >
            {proposals.map((p) => (
              <li
                key={p.id}
                className="gros-tile flex flex-col gap-[var(--space-3)] rounded-[var(--radius-md)] bg-[var(--mist)]"
              >
                <div className="flex flex-wrap items-start justify-between gap-[var(--space-3)]">
                  <div className="flex min-w-0 flex-col gap-[var(--space-1)]">
                    <h3 className="type-body-strong">{p.title}</h3>
                    <p className="type-caption text-[var(--stone)]">
                      {[p.state, p.ends ? `Ends ${p.ends}` : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  {p.canDecide ? <Status kind="needs_you" /> : null}
                </div>
                <p className="type-body break-words">{p.consequence}</p>
                <details>
                  <summary className="type-caption cursor-pointer text-[var(--ink)]">
                    Show the exact change
                  </summary>
                  <pre className="type-caption mt-[var(--space-3)] overflow-x-auto rounded-[var(--radius-sm)] bg-[var(--white)] p-[var(--space-3)] break-words whitespace-pre-wrap">
                    {p.payload}
                  </pre>
                </details>
                {p.canDecide ? (
                  <div className="flex flex-wrap items-start gap-[var(--space-2)]">
                    <GrosButton
                      label="Confirm change"
                      spokenLabel={p.title}
                      kind={p.id === first ? 'main' : 'outline'}
                      size="row"
                      confirm={confirmWords[p.kind]}
                      fields={{
                        kind: 'decide',
                        proposal: p.id,
                        hash: p.hash,
                        decision: 'confirmed'
                      }}
                    />
                    <GrosButton
                      label="Reject change"
                      spokenLabel={p.title}
                      kind="quiet"
                      fields={{
                        kind: 'decide',
                        proposal: p.id,
                        hash: p.hash,
                        decision: 'rejected'
                      }}
                    />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </ActionAnswers>
      </div>
    </Card>
  )
}
