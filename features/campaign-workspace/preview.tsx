import { FileText, Image as ImageIcon, MessageSquare } from 'lucide-react'
import type { CampaignFormat } from './contracts'

export function CampaignPreview({
  title,
  channel,
  html,
  text,
  scheduled = false,
  large = false
}: {
  title: string
  channel: CampaignFormat
  html: string | null
  text: string | null
  scheduled?: boolean
  large?: boolean
}) {
  if (channel === 'sms')
    return (
      <div
        className={`campaign-preview campaign-sms ${large ? 'is-large' : ''}`}
      >
        <div className="campaign-phone-top">
          <span />
          <span />
        </div>
        {text ? (
          <p className="campaign-sms-bubble">{text}</p>
        ) : (
          <MessageSquare size={30} />
        )}
      </div>
    )
  if (html)
    return (
      <div
        className={`campaign-preview campaign-design ${large ? 'is-large' : ''}`}
      >
        <iframe
          title={`${title} design`}
          srcDoc={html}
          sandbox=""
          referrerPolicy="no-referrer"
          loading="lazy"
          tabIndex={-1}
        />
      </div>
    )
  return (
    <div
      className={`campaign-preview campaign-letter ${large ? 'is-large' : ''}`}
    >
      {text ? (
        <p>{text}</p>
      ) : (
        <div className="campaign-preview-empty">
          {channel === 'email_design' ? (
            <ImageIcon size={30} />
          ) : (
            <FileText size={30} />
          )}
          <span>
            {scheduled
              ? 'Open campaign to view its design'
              : channel === 'email_design'
                ? 'Design not created yet'
                : 'Message not written yet'}
          </span>
        </div>
      )}
    </div>
  )
}
