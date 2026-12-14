import { ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Field } from '@/components/gros/input'
import { saveMaxDiscount } from '@/features/offers/actions'
import { pauseAutopilot, saveAutopilot } from './actions'
import { rulesInWords, weekdayNames, type Autopilot } from './rules'

export type AutopilotPanelView = {
  owner: boolean
  /** Null when the rules could not be read. */
  autopilot: Autopilot | null
  /** The max discount and its revision, or null when unread. */
  offers: { maxDiscountPercent: number | null; revision: number } | null
}

const status = (a: Autopilot) =>
  !a.enabled ? 'Off' : a.paused ? 'Paused' : 'On'

/**
 * The Campaigns autopilot (AUD-AUTO-001, owner must-have, December 2026):
 * a "Run my emails" switch, a small rules panel (max discount, emails per
 * week, no-email days) and a one-tap Pause. A basic working panel; the
 * final design comes later.
 */
export function AutopilotPanel({ view }: { view: AutopilotPanelView }) {
  const a = view.autopilot
  return (
    <section
      className="campaign-autopilot flex flex-col gap-[var(--space-4)] rounded-[var(--radius-card,24px)] bg-[var(--surface,white)] p-[var(--space-5)]"
      aria-label="Run my emails"
    >
      <div className="flex flex-wrap items-center justify-between gap-[var(--space-3)]">
        <div className="flex flex-col gap-[var(--space-1)]">
          <h2 className="type-heading">Run my emails</h2>
          {a ? (
            <p className="type-caption text-[var(--ink-soft)]">
              <strong>{status(a)}</strong> · {rulesInWords(a)}
            </p>
          ) : (
            <p role="alert" className="type-caption text-[var(--signal-ink)]">
              The autopilot did not open. Reload the page to try again.
            </p>
          )}
        </div>
        {a?.enabled && view.owner ? (
          <ActionButton
            action={pauseAutopilot}
            label={a.paused ? 'Resume' : 'Pause'}
            kind={a.paused ? 'main' : 'outline'}
            fields={{ pause: a.paused ? 'false' : 'true' }}
          />
        ) : null}
      </div>
      {a?.enabled && !a.paused ? (
        <p className="type-caption">
          GROS plans the next 15 days by itself when the current plan has 3 days
          or less left, and chooses offers within your max discount and codes.
          Emails stay Klaviyo drafts until you schedule them.
        </p>
      ) : null}
      {view.owner && a ? (
        <details className="flex flex-col gap-[var(--space-4)]">
          <summary className="type-caption cursor-pointer underline underline-offset-2">
            Autopilot rules
          </summary>
          <div className="mt-[var(--space-4)] flex flex-col gap-[var(--space-5)]">
            {view.offers ? (
              <ActionButton
                action={saveMaxDiscount}
                label="Save max discount"
                kind="outline"
                fields={{ revision: String(view.offers.revision) }}
              >
                <Field
                  label="Max discount, percent off (0 to 100)"
                  name="percent"
                  inputMode="numeric"
                  autoComplete="off"
                  defaultValue={view.offers.maxDiscountPercent ?? ''}
                  required
                />
              </ActionButton>
            ) : (
              <ButtonLink
                href="/settings"
                label="Set the max discount in Settings"
                kind="quiet"
              />
            )}
            <ActionButton
              action={saveAutopilot}
              label="Save rules"
              fields={{ revision: String(a.revision) }}
            >
              <label className="flex items-center gap-[var(--space-2)]">
                <input
                  type="checkbox"
                  name="run"
                  value="on"
                  defaultChecked={a.enabled}
                />
                <span className="type-body">Let GROS run my emails</span>
              </label>
              <label className="flex flex-col gap-[var(--space-2)]">
                <span className="gros-field-label">Emails per week</span>
                <select
                  name="sends"
                  defaultValue={a.sendsPerWeek ? String(a.sendsPerWeek) : ''}
                  className="gros-input"
                >
                  <option value="">My usual Klaviyo rhythm</option>
                  <option value="2">2 a week</option>
                  <option value="3">3 a week</option>
                  <option value="4">4 a week</option>
                </select>
              </label>
              <fieldset className="flex flex-col gap-[var(--space-2)]">
                <legend className="gros-field-label">
                  No emails on these days
                </legend>
                <div className="flex flex-wrap gap-[var(--space-3)]">
                  {weekdayNames.map((name, day) => (
                    <label
                      key={name}
                      className="flex items-center gap-[var(--space-1)]"
                    >
                      <input
                        type="checkbox"
                        name="weekday"
                        value={day}
                        defaultChecked={a.weekdays.includes(day)}
                      />
                      <span className="type-caption">{name.slice(0, 3)}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <Field
                label="No-email dates (like 2026-12-25, separated by commas)"
                name="dates"
                autoComplete="off"
                defaultValue={a.dates.join(', ')}
              />
            </ActionButton>
          </div>
        </details>
      ) : null}
    </section>
  )
}
