'use client'

import { useEffect, useState } from 'react'
import { ImageOff } from 'lucide-react'
import type { CampaignCard } from './contracts'
import type { KlaviyoDesign } from './klaviyo-design'
import { CampaignPreview } from './preview'

/** Designs read since the page opened: opening one again shows it at once. */
const read = new Map<string, KlaviyoDesign>()

const problems = {
  not_connected: 'Connect Klaviyo to see this email.',
  no_access:
    'Your Klaviyo key cannot read emails. Reconnect Klaviyo in Settings.',
  busy: 'Klaviyo is busy. Try again in a minute.',
  unavailable: 'Klaviyo did not send the email.'
} as const

async function load(messageId: string, signal: AbortSignal) {
  const failed: KlaviyoDesign = { state: 'failed', reason: 'unavailable' }
  try {
    const response = await fetch(`/api/v1/campaign-designs/${messageId}`, {
      signal
    })
    return response.ok ? ((await response.json()) as KlaviyoDesign) : failed
  } catch {
    return failed
  }
}

function KlaviyoEmail({
  title,
  messageId
}: {
  title: string
  messageId: string
}) {
  const [design, setDesign] = useState(() => read.get(messageId))
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (read.has(messageId)) return
    const stop = new AbortController()
    void load(messageId, stop.signal).then((found) => {
      if (stop.signal.aborted) return
      if (found.state !== 'failed') read.set(messageId, found)
      setDesign(found)
    })
    return () => stop.abort()
  }, [messageId, attempt])
  if (!design)
    return (
      <p role="status" className="campaign-window-note">
        Getting the email from Klaviyo…
      </p>
    )
  if (design.state === 'ready')
    return (
      <CampaignPreview
        title={title}
        channel="email_design"
        html={design.html}
        text={null}
        large
      />
    )
  return (
    <div className="campaign-window-note" role="status">
      <ImageOff size={26} aria-hidden="true" />
      <p>
        {design.state === 'none'
          ? 'This email is no longer in Klaviyo.'
          : problems[design.reason]}
      </p>
      {design.state === 'failed' ? (
        <button
          type="button"
          className="campaign-button secondary"
          onClick={() => {
            setDesign(undefined)
            setAttempt((n) => n + 1)
          }}
        >
          Try again
        </button>
      ) : null}
    </div>
  )
}

/** A campaign's email: GROS's own copy, or else the one in Klaviyo. */
export function CampaignDesign({ card }: { card: CampaignCard }) {
  if (!card.html && !card.text && card.klaviyoMessageId)
    return (
      <KlaviyoEmail
        key={card.klaviyoMessageId}
        title={card.title}
        messageId={card.klaviyoMessageId}
      />
    )
  return (
    <CampaignPreview
      title={card.title}
      channel={card.channel}
      html={card.html}
      text={card.text}
      scheduled={card.state === 'scheduled' || Boolean(card.klaviyoStatus)}
      large
    />
  )
}
