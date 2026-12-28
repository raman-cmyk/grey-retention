import { ActionButton } from '@/components/gros/action'
import { defaultAssistant } from '@/components/gros/nav'
import { setSmartSending } from './actions'

/** What the Settings page needs for the card; null: flows are not saved yet. */
export type FlowSendingView = {
  /** Null when the setting could not be read. */
  smartSending: boolean | null
  owner: boolean
} | null

/**
 * FLOW-104: the store's Smart Sending choice for the flows GROS makes
 * (owner decision, 26 Dec 2026: one switch in settings, not one per flow).
 * It is read when a flow is saved in Klaviyo, so the card says that a
 * change does not reach a flow that is already there.
 */
export function FlowSendingCard({
  view,
  assistant = defaultAssistant
}: {
  view: NonNullable<FlowSendingView>
  /** The assistant's name (the white label may rename it). */
  assistant?: string
}) {
  const title = 'Flow emails'
  const on = view.smartSending
  return (
    <section aria-label={title} className="min-w-0 scroll-mt-6" id="flows">
      <div className="flex flex-col gap-[var(--space-5)]">
        <h3 className="type-body-strong text-xl">{title}</h3>
        {on === null ? (
          <p className="type-body">
            {assistant} could not read this setting. Reload the page.
          </p>
        ) : (
          <>
            <div className="flex flex-col gap-[var(--space-1)]">
              <p className="type-heading text-2xl">
                Smart Sending is {on ? 'on' : 'off'}
              </p>
              <p className="type-caption text-[var(--stone)]">
                {on
                  ? 'Klaviyo skips a flow email for someone who just got another email from you.'
                  : 'A flow email goes out even to someone who just got another email from you.'}
              </p>
              <p className="type-caption text-[var(--stone)]">
                {assistant} uses this when it saves a flow in Klaviyo. A flow
                that is already there keeps the setting it was saved with;
                change that one in Klaviyo.
              </p>
            </div>
            {view.owner ? (
              <ActionButton
                action={setSmartSending}
                label={on ? 'Turn Smart Sending off' : 'Turn Smart Sending on'}
                kind="outline"
                fields={{ enabled: on ? 'off' : 'on' }}
              />
            ) : null}
          </>
        )}
      </div>
    </section>
  )
}
