import type { Route } from 'next'
import { ActionButton } from '@/components/gros/action'
import { buttonClasses, ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { flowClaudeUrl } from '@/features/client-design/skill'
import { cn } from '@/lib/utils'
import { deleteBuiltFlow } from './actions'
import {
  builtPreview,
  type BuiltEmail,
  type BuiltFlow,
  type EmailState
} from './built'
import { cartMarker } from './cart-block'
import styles from './journey.module.css'
import { ChannelIcon, journeyHref } from './parts'
import { recipes } from './recipes'
import { atWords } from './words'

export const builtHref = (
  id: string,
  email?: number,
  version?: 'plain'
): Route => {
  const q = new URLSearchParams()
  if (email) q.set('email', String(email))
  if (version) q.set('version', version)
  const query = q.toString()
  return `/journey/built/${id}${query ? `?${query}` : ''}` as Route
}

const stateWords: Record<EmailState, string> = {
  waiting: 'Waiting for your Claude',
  designing: 'Claude is designing this',
  stopped: 'Claude stopped',
  look: 'Needs your look',
  ready: 'Ready'
}

/** Where the whole flow stands, for its row on the journey. */
export function builtLine(flow: BuiltFlow) {
  const n = flow.emails.length
  return flow.ready === n
    ? `GROS built this: ${n} emails ready. Not in Klaviyo yet`
    : `GROS is building this: ${flow.ready} of ${n} emails ready`
}

/** The email Claude should work on next: the first one that is not ready. */
export const nextEmail = (flow: BuiltFlow) =>
  flow.emails.find((e) => e.state !== 'ready' && e.state !== 'designing') ??
  null

/**
 * FLOW-102: a flow GROS is building, in the same two panes as a Klaviyo
 * flow: the sequence on the left, the open email beside it.
 */
export function BuiltFlowScreen({
  flow,
  asked,
  version,
  owner,
  store
}: {
  flow: BuiltFlow
  asked: unknown
  version: unknown
  owner: boolean
  store: { name: string | null; site: string | null }
}) {
  const recipe = recipes[flow.kind]
  const open =
    flow.emails.find((e) => String(e.position) === asked) ??
    nextEmail(flow) ??
    flow.emails[0]!
  const next = nextEmail(flow)
  const done = flow.ready === flow.emails.length
  return (
    <>
      <section
        aria-label="Flow"
        className="flex flex-wrap items-center justify-between gap-[var(--space-4)] rounded-[var(--radius-lg)] bg-[var(--white)] px-[var(--space-7)] py-[var(--space-4)]"
      >
        <div className="min-w-0">
          <h1 className="type-page-title break-words">{recipe.name}</h1>
          <p className="type-caption text-[var(--stone)]">
            {done
              ? 'All emails are ready. This flow is saved in GROS only, not in Klaviyo yet'
              : `${flow.ready} of ${flow.emails.length} emails ready. Your Claude designs them one by one`}
          </p>
        </div>
        <div className="flex flex-wrap items-start gap-[var(--space-2)]">
          <ButtonLink
            href={journeyHref}
            label="Back"
            kind="outline"
            size="row"
          />
          {owner ? (
            <ActionButton
              action={deleteBuiltFlow}
              label="Delete"
              kind="outline"
              size="row"
              fields={{ flow: flow.id }}
              confirm="Delete this flow and its emails?"
            />
          ) : null}
          {owner && next ? (
            <a
              href={flowClaudeUrl(next.job)}
              target="_blank"
              rel="noreferrer"
              className={buttonClasses('main', 'row')}
            >
              {flow.emails.some((e) => e.state !== 'waiting')
                ? 'Continue in Claude'
                : 'Open in Claude'}
            </a>
          ) : null}
        </div>
      </section>
      <div className={styles.flow}>
        <Card size="small">
          <h2 className="type-page-title">
            {recipe.startWords.replace(/^./, (c) => c.toUpperCase())}
          </h2>
          <ol
            aria-label="Sequence"
            className={cn(
              styles.steps,
              'mt-[var(--space-4)] flex flex-col gap-1'
            )}
          >
            {flow.emails.map((e) => (
              <li key={e.position}>
                <Link
                  href={builtHref(flow.id, e.position)}
                  scroll={false}
                  aria-current={e === open ? 'true' : undefined}
                  aria-label={`Email, ${atWords(e.waitHours)}: ${e.subject ?? e.title}, ${stateWords[e.state]}`}
                  className={styles.message}
                >
                  <ChannelIcon channel="email" />
                  <span className="min-w-0 flex-1">
                    <span className="type-label flex justify-between gap-2 font-semibold">
                      {atWords(e.waitHours)}
                      <span
                        className={
                          e.state === 'ready'
                            ? 'text-[var(--forest)]'
                            : 'text-[var(--stone)]'
                        }
                      >
                        {stateWords[e.state]}
                      </span>
                    </span>
                    <span className="type-caption block truncate text-[var(--stone)]">
                      {e.subject ?? e.title}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
            <li className="type-label px-3 py-2 text-[var(--stone)]">
              Stops when {recipe.stopWords}
            </li>
          </ol>
        </Card>
        <Card size="small">
          <OpenEmail
            flow={flow}
            email={open}
            plain={version === 'plain'}
            owner={owner}
            store={store}
          />
        </Card>
      </div>
    </>
  )
}

function OpenEmail({
  flow,
  email,
  plain,
  owner,
  store
}: {
  flow: BuiltFlow
  email: BuiltEmail
  plain: boolean
  owner: boolean
  store: { name: string | null; site: string | null }
}) {
  const swaps = !!email.html?.includes(cartMarker)
  return (
    <>
      <h2 className="type-page-title">{atWords(email.waitHours)}, email</h2>
      <p className="type-label mt-1 text-[var(--stone)]">{email.title}</p>
      {email.subject ? (
        <>
          <p className="type-body-strong mt-[var(--space-3)] break-words">
            {email.subject}
          </p>
          {email.preview ? (
            <p className="type-caption break-words text-[var(--stone)]">
              {email.preview}
            </p>
          ) : null}
        </>
      ) : null}
      {email.state === 'look' || email.state === 'stopped' ? (
        <p className="type-body mt-[var(--space-3)] break-words">
          {email.state === 'look'
            ? (email.problem ?? 'Claude could not finish this email.')
            : 'Claude stopped before this email was finished. Continue to pick it up where it stopped.'}
        </p>
      ) : null}
      {email.html && swaps ? (
        <nav
          aria-label="Preview"
          className="mt-[var(--space-3)] flex flex-wrap gap-1.5"
        >
          {(
            [
              ['With a product', undefined],
              ['Without product details', 'plain']
            ] as const
          ).map(([label, v]) => (
            <Link
              key={label}
              href={builtHref(flow.id, email.position, v)}
              scroll={false}
              aria-current={plain === !!v ? 'true' : undefined}
              className={cn(styles.way, styles.pick)}
            >
              {label}
            </Link>
          ))}
        </nav>
      ) : null}
      <div className={cn(styles.stagePreview, 'mt-[var(--space-4)]')}>
        {email.html ? (
          <div className="flex w-full flex-col items-center gap-2">
            <iframe
              title={email.subject ?? 'Email'}
              sandbox=""
              referrerPolicy="no-referrer"
              srcDoc={builtPreview(
                email.html,
                plain && swaps ? 'plain' : 'sample',
                store
              )}
              className={styles.design}
            />
            {swaps ? (
              <p className="type-caption text-[var(--stone)]">
                {plain
                  ? 'What a reader gets when Klaviyo has no details of their product'
                  : 'The product is a sample. Each reader gets the one they left'}
              </p>
            ) : null}
          </div>
        ) : (
          <div className="flex max-w-[420px] flex-col items-start gap-[var(--space-3)]">
            <p className="type-body">
              {email.state === 'designing'
                ? 'Claude is designing this email now. It shows here when it is saved.'
                : owner
                  ? 'This email is designed in your own Claude. Open it there to start.'
                  : 'The workspace owner starts this email in their Claude.'}
            </p>
            {owner && email.state !== 'designing' ? (
              <a
                href={flowClaudeUrl(email.job)}
                target="_blank"
                rel="noreferrer"
                className={buttonClasses('outline', 'row')}
              >
                Open this email in Claude
              </a>
            ) : null}
          </div>
        )}
      </div>
    </>
  )
}
