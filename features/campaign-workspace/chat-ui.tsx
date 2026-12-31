'use client'
import { createContext, useContext, useState } from 'react'
import { mixKindLabel, mixKinds, mixWords, type Mix } from './month-mix'
import { ArrowRight, FileText, Image, Mail, MessageSquare } from 'lucide-react'
import type { z } from 'zod'
import { PlanApprove } from './plan-approve'
import {
  campaignUiSchema,
  formatLabel,
  type CampaignCard,
  type CampaignPlan
} from './contracts'
export const CampaignPlanReviewContext = createContext<
  ((campaign: CampaignPlan['campaigns'][number]) => void) | null
>(null)

/** CAMP-MONTH-001: the plan is open beside this chat, so it is not repeated. */
export const PlanBesideChat = createContext(false)

export const campaignIcon = {
  email_design: Image,
  email_text: FileText,
  sms: MessageSquare
}
/** A picture for a design, a page of lines for text, an envelope if unknown. */
export const cardIcon = (
  card: Pick<CampaignCard, 'channel' | 'formatUnknown'>
) => (card.formatUnknown ? Mail : campaignIcon[card.channel])
export function CampaignChatUi({
  ui,
  reply,
  disabled = false,
  chat,
  approved = false
}: {
  ui: z.infer<typeof campaignUiSchema>
  reply: (text: string) => void
  disabled?: boolean
  /** The chat of this plan, when the owner can approve it. */
  chat?: string
  approved?: boolean
}) {
  const [values, setValues] = useState<Record<string, string>>({})
  const review = useContext(CampaignPlanReviewContext)
  const beside = useContext(PlanBesideChat)
  if (ui.type === 'plan' && beside) return null
  // Its cards are the ones of "Send an email" (send-chat.tsx).
  if (ui.type === 'email') return null
  if (ui.type === 'choices')
    return (
      <form
        className="campaign-chat-card"
        onSubmit={(e) => {
          e.preventDefault()
          if (disabled) return
          reply(
            ui.fields
              .map((f) => `${f.label}: ${values[f.label] ?? f.options[0]}`)
              .join('\n')
          )
        }}
      >
        <h3 className="type-heading">{ui.question}</h3>
        <div className="campaign-fields">
          {ui.fields.map((f, i) => (
            <label key={`${f.label}:${i}`}>
              <span>{f.label}</span>
              <select
                className="campaign-input"
                disabled={disabled}
                value={values[f.label] ?? f.options[0]}
                onChange={(e) =>
                  setValues((v) => ({ ...v, [f.label]: e.target.value }))
                }
              >
                {f.options.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <button className="campaign-button" type="submit" disabled={disabled}>
          Continue <ArrowRight size={18} />
        </button>
      </form>
    )
  // CAMP-MONTH-001: counted from the plan itself, so he sees what he got.
  const kinds = Object.fromEntries(
    mixKinds.map((k) => [k, ui.campaigns.filter((c) => c.kind === k).length])
  ) as Mix
  return (
    <section className="campaign-chat-card" aria-label={ui.title}>
      <h3 className="type-heading">{ui.title}</h3>
      {mixWords(kinds) ? <p>{mixWords(kinds)}</p> : null}
      {chat || approved ? (
        <PlanApprove
          chat={chat ?? ''}
          plan={{ title: ui.title, campaigns: ui.campaigns }}
          approved={approved}
          disabled={disabled}
        />
      ) : null}
      <ol className="campaign-plan-rows">
        {ui.campaigns.map((c, i) => {
          const Icon = campaignIcon[c.channel]
          return (
            <li key={`${c.date}:${i}`}>
              <span className="campaign-plan-date">
                {new Date(`${c.date}T12:00:00Z`).toLocaleDateString('en-US', {
                  day: 'numeric',
                  month: 'short',
                  timeZone: 'UTC'
                })}
              </span>
              <Icon size={20} aria-label={formatLabel[c.channel]} />
              <div>
                <strong>{c.title}</strong>
                <p>
                  {c.kind ? `${mixKindLabel[c.kind]}. ` : ''}
                  {c.goal}
                </p>
              </div>
              {review ? (
                <button
                  type="button"
                  className="campaign-text-button"
                  disabled={disabled}
                  onClick={() => review(c)}
                >
                  Review draft <ArrowRight size={16} />
                </button>
              ) : (
                <button
                  type="button"
                  className="campaign-text-button"
                  disabled={disabled}
                  onClick={() =>
                    reply(
                      `Build this campaign with GROS: ${JSON.stringify(c)}. Find the real brand facts, products and assets first. ${c.reference ? `Use authorized reference ${c.reference} for layout only.` : 'Suggest authorized library references or create from our brand guidelines.'} Save the complete creative as editable work and show its design or message here. Do not schedule or send.`
                    )
                  }
                >
                  Create <ArrowRight size={16} />
                </button>
              )}
            </li>
          )
        })}
      </ol>
      <button
        type="button"
        className="campaign-text-button"
        disabled={disabled}
        onClick={() =>
          reply(
            'Help me refine this saved campaign plan. Ask what I want to change using inline choices for dates, formats, cadence or references, then return the complete revised calendar.'
          )
        }
      >
        Refine plan
      </button>
    </section>
  )
}
