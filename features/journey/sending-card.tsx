import { ActionButton } from '@/components/gros/action'
import { defaultAssistant } from '@/components/gros/nav'
import { setSmartSending } from './actions'
import type { JourneySettings } from './sending'

/** What the Settings page needs for the card; null: flows are not saved yet. */
export type FlowSendingView = {
  /** Null when the settings could not be read. */
  sending: JourneySettings | null
  owner: boolean
} | null

/**
 * FLOW-104: the store's Smart Sending choice for the flows GROS makes
 * (owner decision, 26 Dec 2026: one switch in settings, not one per flow).
 * It is read when a flow is saved in Klaviyo, so the card says that a
 * change does not reach a flow that is already there. FLOW-115: the texts
 * have their own switch, because Klaviyo counts them apart.
 */
export function FlowSendingCard({
  view,
  assistant = defaultAssistant
}: {
  view: NonNullable<FlowSendingView>
  /** The assistant's name (the white label may rename it). */
  assistant?: string
}) {
  const title = 'Flow emails and texts'
  const { sending } = view
  const switches = sending
    ? ([
        {
          channel: 'email',
          name: 'emails',
          on: sending.smartSending,
          skips:
            'Klaviyo skips a flow email for someone who just got another email from you.',
          sends:
            'A flow email goes out even to someone who just got another email from you.'
        },
        {
          channel: 'text',
          name: 'texts',
          on: sending.textSmartSending,
          skips:
            'Klaviyo skips a flow text for someone who just got another text from you.',
          sends:
            'A flow text goes out even to someone who just got another text from you.'
        }
      ] as const)
    : null
  return (
    <section aria-label={title} className="min-w-0 scroll-mt-6" id="flows">
      <div className="flex flex-col gap-[var(--space-5)]">
        <h3 className="type-body-strong text-xl">{title}</h3>
        {!switches ? (
          <p className="type-body">
            {assistant} could not read this setting. Reload the page.
          </p>
        ) : (
          <>
            {switches.map((s) => (
              <div
                key={s.channel}
                className="flex flex-wrap items-center justify-between gap-[var(--space-4)]"
              >
                <div className="flex min-w-0 flex-col gap-[var(--space-1)]">
                  <p className="type-heading text-2xl">
                    Smart Sending for {s.name} is {s.on ? 'on' : 'off'}
                  </p>
                  <p className="type-caption text-[var(--stone)]">
                    {s.on ? s.skips : s.sends}
                  </p>
                </div>
                {view.owner ? (
                  <ActionButton
                    action={setSmartSending}
                    label={s.on ? 'Turn off' : 'Turn on'}
                    spokenLabel={`Smart Sending for ${s.name}`}
                    kind="outline"
                    fields={{
                      enabled: s.on ? 'off' : 'on',
                      channel: s.channel
                    }}
                  />
                ) : null}
              </div>
            ))}
            <p className="type-caption text-[var(--stone)]">
              {assistant} uses these when it saves a flow in Klaviyo. A flow
              that is already there keeps the setting it was saved with; change
              that one in Klaviyo.
            </p>
          </>
        )}
      </div>
    </section>
  )
}
