import type { Route } from 'next'
import type { ReactNode } from 'react'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink, buttonClasses } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import { defaultAssistant } from '@/components/gros/nav'
import { ErrorState } from '@/components/gros/states'
import { BrandFrame, type BrandMenuView } from '@/features/brand-profile/frame'
import { controlClass } from '@/features/brand-profile/screen'
import { KeepFresh } from '@/features/strategy/refresh'
import { UndoButton } from '@/features/brand-undo/button'
import { addOwnAngle, decideAngle, saveAdsAnswer } from './actions'
import { AddOwnAngle } from './add-own'
import { learnFromAdsUrl } from './ads-prompt'
import { maxPasteChars } from './ads-paste'
import type { AnglesView } from './page-model'
import { angleChars, nicheChars } from './words'
import { maxAngles, type Angle } from './view'

/**
 * Angles (ANGLE-001), a GROS page under Brand at `/brand/angles`: the
 * reasons to buy GROS found in past emails and ads, each with one line of
 * proof. The owner approves, edits or refuses each; nothing is used before.
 */
export function AnglesScreen({
  view,
  menu = null,
  assistant = defaultAssistant
}: {
  view: AnglesView
  /** The Brand menu beside it (UI-BRAND-8); null when Brand did not open. */
  menu?: BrandMenuView | null
  assistant?: string
}) {
  return (
    <BrandFrame current="angles" menu={menu} assistant={assistant}>
      {menu ? null : (
        <div>
          <ButtonLink href="/brand" label="Back to Brand" kind="quiet" />
        </div>
      )}
      {view.state === 'error' ? (
        <ErrorState
          title="Angles did not open"
          reason={view.reason}
          action={
            <ButtonLink href={'/brand/angles' as Route} label="Try again" />
          }
        />
      ) : (
        <>
          <AngleList view={view} assistant={assistant} />
          {view.owner ? <LearnFromAds prompt={view.adsPrompt} /> : null}
        </>
      )}
    </BrandFrame>
  )
}

type Ready = Extract<AnglesView, { state: 'ready' }>
const Quiet = ({ children }: { children: ReactNode }) => (
  <p className="type-body text-[var(--stone)]">{children}</p>
)

/** The card's title; for the owner with Undo and "Add your own". */
function AngleHeading({
  view,
  children
}: {
  view: Ready
  children: ReactNode
}) {
  const title = (
    <div className="flex min-w-0 flex-col gap-[var(--space-2)]">{children}</div>
  )
  if (!view.owner) return title
  return (
    <AddOwnAngle
      action={addOwnAngle}
      chars={{ words: angleChars.max, niche: nicheChars.max }}
      title={title}
      undo={
        <UndoButton change={view.undo} of={view.undo?.label ?? 'angle'} named />
      }
    />
  )
}

function AngleList({ view, assistant }: { view: Ready; assistant: string }) {
  const title =
    view.angles.length && !view.approved ? 'Approve your angles' : 'Your angles'
  return (
    <Card label={title}>
      <ActionAnswers>
        <div className="flex flex-col gap-[var(--space-6)]">
          <AngleHeading view={view}>
            <h2 className="type-heading">{title}</h2>
            <Quiet>
              An angle is the reason to buy. {assistant} only uses the ones you
              approve.
              {view.owner ? '' : ' Only the workspace owner can approve them.'}
            </Quiet>
          </AngleHeading>
          {view.angles.length ? (
            <ul className="flex flex-col">
              {view.angles.map((a) => (
                <AngleItem key={a.id} angle={a} owner={view.owner} />
              ))}
            </ul>
          ) : view.emails ? null : (
            <Quiet>No angles found yet.</Quiet>
          )}
          {view.more ? (
            <Quiet>
              {view.approved >= maxAngles
                ? `${view.more} more found. You can approve ${maxAngles} at most.`
                : `${view.more} more to check after these.`}
            </Quiet>
          ) : null}
          {view.emails === 'reading' ? (
            <>
              <Quiet>
                {assistant} is reading your past emails. New angles show here.
              </Quiet>
              <KeepFresh />
            </>
          ) : view.emails === 'waiting' ? (
            <Quiet>
              {assistant} could not read all your past emails. It tries again in
              about an hour.
            </Quiet>
          ) : null}
        </div>
      </ActionAnswers>
    </Card>
  )
}

/** One angle with Approve, Edit and Not us; setup shows it too. */
export function AngleItem({ angle, owner }: { angle: Angle; owner: boolean }) {
  const fields = { id: angle.id, revision: String(angle.revision) }
  return (
    <li className="flex flex-col gap-[var(--space-3)] border-t border-[var(--mist)] py-[var(--space-5)] first:border-t-0 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-[var(--space-6)]">
        <div className="flex min-w-0 flex-col gap-[var(--space-1)]">
          <h3 className="type-body-strong break-words">{angle.words}</h3>
          <p className="type-caption text-[var(--stone)]">{angle.proof}</p>
          {angle.niche ? (
            <p className="type-caption text-[var(--stone)]">
              Only for {angle.niche}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-start gap-[var(--space-2)]">
          {angle.state === 'approved' ? (
            <span className="type-body flex h-[var(--control-sm)] items-center px-[var(--space-3)]">
              Approved
            </span>
          ) : owner ? (
            <ActionButton
              action={decideAngle}
              label="Approve"
              spokenLabel={angle.words}
              kind="outline"
              size="row"
              fields={{ ...fields, decision: 'approve' }}
            />
          ) : null}
          {owner ? (
            <ActionButton
              action={decideAngle}
              label="Not us"
              spokenLabel={angle.words}
              kind="quiet"
              fields={{ ...fields, decision: 'reject' }}
              confirm={`Remove “${angle.words}”? GROS will not suggest it again.`}
            />
          ) : null}
        </div>
      </div>
      {owner ? (
        // A saved edit is a new version: the form closes with it.
        <details key={angle.revision}>
          <summary
            className="type-body w-fit cursor-pointer text-[var(--stone)]"
            aria-label={`Edit: ${angle.words}`}
          >
            Edit
          </summary>
          <div className="pt-[var(--space-4)]">
            <ActionButton
              action={decideAngle}
              label="Save"
              spokenLabel={angle.words}
              kind="outline"
              size="row"
              fields={{ ...fields, decision: 'edit' }}
            >
              <Field
                label="Angle"
                name="words"
                defaultValue={angle.words}
                maxLength={angleChars.max}
                required
              />
              <Field
                label="Only for (empty when it fits everyone)"
                name="niche"
                defaultValue={angle.niche ?? ''}
                maxLength={nicheChars.max}
              />
            </ActionButton>
          </div>
        </details>
      ) : null}
    </li>
  )
}

export function LearnFromAds({ prompt }: { prompt: string | null }) {
  const title = 'Learn from my ads'
  return (
    <Card label={title}>
      <div className="flex flex-col gap-[var(--space-6)]">
        <div className="flex items-start justify-between gap-[var(--space-6)]">
          <div className="flex min-w-0 flex-col gap-[var(--space-2)]">
            <h2 className="type-heading">{title}</h2>
            <Quiet>
              Claude reads your Meta ads in your Chrome. It changes nothing.
              Paste its answer below.
            </Quiet>
          </div>
          {prompt ? (
            <a
              href={learnFromAdsUrl(prompt)}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClasses('main')}
            >
              Learn from my ads
            </a>
          ) : (
            <ButtonLink href="/brand/voice" label="Add your website" />
          )}
        </div>
        {prompt ? (
          <>
            <ActionButton
              action={saveAdsAnswer}
              label="Save answer"
              kind="outline"
            >
              <div className="flex flex-col gap-[var(--space-2)]">
                <label
                  htmlFor="ads-answer"
                  className="gros-field-label text-[var(--ink)]"
                >
                  Claude’s answer
                </label>
                <textarea
                  id="ads-answer"
                  name="answer"
                  required
                  rows={5}
                  maxLength={maxPasteChars}
                  className={`${controlClass} py-[var(--space-3)]`}
                />
              </div>
            </ActionButton>
            <details>
              <summary className="type-body w-fit cursor-pointer text-[var(--stone)]">
                Claude opened empty? Copy the prompt
              </summary>
              <textarea
                aria-label="Prompt for Claude"
                readOnly
                rows={8}
                defaultValue={prompt}
                className={`${controlClass} mt-[var(--space-3)] py-[var(--space-3)]`}
              />
            </details>
          </>
        ) : null}
      </div>
    </Card>
  )
}
