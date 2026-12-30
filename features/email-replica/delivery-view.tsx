import type { ReactNode } from 'react'
import { Check, ChevronLeft, X } from 'lucide-react'
import { whenLabel } from '@/features/campaign-workspace/when-label'
import { localDateTime } from '@/lib/local-time'
import type { ReferenceCampaignView } from './campaign-actions'

export type DeliveryStage =
  'review' | 'sending' | 'scheduled' | 'returning' | 'check'

const titles: Record<DeliveryStage, string> = {
  review: 'Ready to schedule?',
  sending: 'Putting it in Klaviyo',
  scheduled: 'Scheduled in Klaviyo',
  returning: 'Pulling it back to draft',
  check: 'Check this in Klaviyo'
}
const steps = [
  'Email and pictures',
  'Campaign and audience',
  'Send time',
  'Confirmed by Klaviyo'
]

/** "Fri, Jan 1 at 10:00 AM, New York time". A pushed campaign shows the
 * moment that was sent to Klaviyo, not text still being edited. */
function sendLabel(campaign: ReferenceCampaignView, stage: DeliveryStage) {
  const { edits, sendAt, timezone } = campaign
  const [date, time] =
    stage !== 'review' && sendAt
      ? localDateTime(sendAt, timezone).split('T')
      : [edits.date, edits.time]
  if (!date) return null
  const place = timezone.split('/').at(-1)!.replace(/_/g, ' ')
  return `${whenLabel(date, time ?? null)}, ${place} time`
}

/** One approved email on its way to Klaviyo: the last look before it goes,
 * each real step while it goes, and where it ended up. */
export function DeliveryView({
  stage,
  campaign,
  design,
  tools,
  problem,
  busy,
  close,
  back,
  schedule,
  pullBack
}: {
  stage: DeliveryStage
  campaign: ReferenceCampaignView
  design: ReactNode
  tools: ReactNode
  problem: ReactNode
  busy: boolean
  close: () => void
  back: () => void
  schedule: () => void
  pullBack: () => void
}) {
  const { edits, klaviyoUrl } = campaign
  const when = sendLabel(campaign, stage)
  const audience =
    campaign.audiences.find(({ id }) => id === edits.audience) ??
    (campaign.plannedAudience?.id === edits.audience
      ? campaign.plannedAudience
      : null)
  const done = campaign.delivery?.done ?? 0
  const openKlaviyo = (className: string) =>
    klaviyoUrl ? (
      <a
        className={className}
        href={klaviyoUrl}
        target="_blank"
        rel="noopener noreferrer"
      >
        Open in Klaviyo
      </a>
    ) : null
  return (
    <div className="reference-delivery-layout">
      <section
        className="reference-design-frame reference-delivery-frame"
        aria-label="Your email"
      >
        <div className="reference-delivery-design">{design}</div>
        <div className="reference-design-actions">{tools}</div>
      </section>
      <div className="reference-delivery-side">
        <header className="reference-delivery-header">
          {stage === 'review' ? (
            <button
              type="button"
              className="reference-icon-button"
              aria-label="Back to editing"
              disabled={busy}
              onClick={back}
            >
              <ChevronLeft size={20} />
            </button>
          ) : (
            <span
              className="reference-delivery-mark"
              data-stage={stage}
              aria-hidden="true"
            >
              {stage === 'scheduled' ? <Check size={22} /> : null}
              {stage === 'check' ? '!' : null}
            </span>
          )}
          <button
            type="button"
            className="reference-icon-button"
            aria-label="Close campaign designer"
            onClick={close}
          >
            <X size={20} />
          </button>
        </header>
        <div className="reference-delivery-body">
          <div>
            <h2
              id="reference-delivery-title"
              role={stage === 'review' ? undefined : 'status'}
            >
              {titles[stage]}
            </h2>
            {when ? <p>{when}</p> : null}
          </div>
          {stage === 'sending' ? (
            <>
              <ol
                className="reference-delivery-steps"
                aria-label="Progress in Klaviyo"
              >
                {steps.map((label, index) => (
                  <li
                    key={label}
                    data-done={index < done}
                    aria-current={index === done ? 'step' : undefined}
                  >
                    <span aria-hidden="true">
                      {index < done ? <Check size={14} /> : null}
                    </span>
                    {label}
                  </li>
                ))}
              </ol>
              {campaign.delivery?.waiting ? (
                <p className="reference-delivery-note" role="status">
                  This needs a little longer. GROS continues soon.
                </p>
              ) : null}
            </>
          ) : stage === 'review' || stage === 'scheduled' ? (
            <dl>
              <div>
                <dt>Subject</dt>
                <dd>{edits.subject}</dd>
              </div>
              {edits.preview ? (
                <div>
                  <dt>Preview text</dt>
                  <dd>{edits.preview}</dd>
                </div>
              ) : null}
              {audience ? (
                <div>
                  <dt>Goes to</dt>
                  <dd>{audience.label}</dd>
                </div>
              ) : null}
            </dl>
          ) : null}
          {problem}
        </div>
        <footer className="reference-delivery-actions">
          {stage === 'review' ? (
            <button
              type="button"
              className="reference-primary"
              disabled={busy}
              aria-busy={busy}
              onClick={schedule}
            >
              Schedule campaign
            </button>
          ) : stage === 'scheduled' ? (
            <>
              <div>
                {openKlaviyo('reference-secondary')}
                <button
                  type="button"
                  className="reference-primary"
                  onClick={close}
                >
                  Done
                </button>
              </div>
              {campaign.canPullBack ? (
                <button
                  type="button"
                  className="reference-delivery-quiet"
                  disabled={busy}
                  aria-busy={busy}
                  onClick={pullBack}
                >
                  Pull back to draft
                </button>
              ) : null}
            </>
          ) : stage === 'check' ? (
            <div>
              {campaign.canPullBack ? (
                <button
                  type="button"
                  className="reference-secondary"
                  disabled={busy}
                  aria-busy={busy}
                  onClick={pullBack}
                >
                  {done < 3 ? 'Pull back to draft' : 'Check again'}
                </button>
              ) : null}
              {openKlaviyo('reference-primary') ?? (
                <button
                  type="button"
                  className="reference-primary"
                  onClick={close}
                >
                  Close
                </button>
              )}
            </div>
          ) : (
            <>
              <p className="reference-delivery-note">
                You can close this window.
              </p>
              <button
                type="button"
                className="reference-secondary"
                onClick={close}
              >
                Close
              </button>
            </>
          )}
        </footer>
      </div>
    </div>
  )
}
