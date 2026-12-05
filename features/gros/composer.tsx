'use client'

import { useRef, useState } from 'react'
import { ArrowUp, ChevronDown, SlidersHorizontal } from 'lucide-react'
import { Modal } from '@/components/ui/modal'
import { GrosButton } from './gros-button'
import { Choice, TextBox } from './fields'

export function Composer({
  chat,
  campaigns,
  references,
  owner,
  question,
  onQuestion,
  onSend,
  working,
  campaign,
  onCampaign,
  mcpConnected = false
}: {
  chat: string | null
  campaigns: readonly { id: string; title: string }[]
  references: readonly { id: string; subject: string }[]
  owner: boolean
  question: string
  onQuestion: (text: string) => void
  onSend: () => void
  working: boolean
  campaign: string
  onCampaign: (id: string) => void
  mcpConnected?: boolean
}) {
  const [intent, setIntent] = useState('edit_goal')
  const [actionsOpen, setActionsOpen] = useState(false)
  const [contextOpen, setContextOpen] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  return (
    <div className="w-full">
      <form
        aria-label="Message GROS"
        onSubmit={(e) => {
          e.preventDefault()
          if (question.trim() && !working) onSend()
        }}
        className="rounded-[22px] border border-[#dedfd8] bg-white px-4 pt-3 pb-3 shadow-[0_4px_20px_#00000005] focus-within:border-[var(--forest)]"
      >
        <label htmlFor="gros-message" className="sr-only">
          Your question
        </label>
        <textarea
          ref={input}
          id="gros-message"
          name="question"
          placeholder="Ask anything about your brand, analyze results, or create something…"
          value={question}
          maxLength={5000}
          rows={2}
          disabled={working}
          onChange={(e) => {
            onQuestion(e.target.value)
            e.target.style.height = 'auto'
            e.target.style.height = `${Math.min(e.target.scrollHeight, 200)}px`
          }}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault()
              if (question.trim() && !working) onSend()
            }
          }}
          className="block min-h-[66px] w-full resize-none bg-transparent px-1 py-2 text-[15px] leading-6 text-[var(--ink)] outline-none placeholder:text-[#898d83] disabled:opacity-70"
        />
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={working}
            aria-expanded={contextOpen}
            onClick={() => setContextOpen(!contextOpen)}
            className="inline-flex max-w-[80%] items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-[var(--stone)] hover:bg-[var(--mist)] focus-visible:outline-2 focus-visible:outline-[var(--forest)]"
          >
            <SlidersHorizontal size={14} aria-hidden />
            <span className="truncate">
              {campaign
                ? campaigns.find((c) => c.id === campaign)?.title
                : 'Workspace context'}
            </span>
            <ChevronDown size={13} aria-hidden />
          </button>
          <button
            type="submit"
            aria-label="Send"
            disabled={!question.trim() || working}
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[var(--forest)] text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--forest)] disabled:cursor-not-allowed disabled:bg-[#e5e7e0] disabled:text-[#909689]"
          >
            <ArrowUp size={19} aria-hidden />
          </button>
        </div>
        {contextOpen ? (
          <div className="mt-3 border-t border-[var(--line)] pt-3">
            <label
              htmlFor="ask-context"
              className="mb-1 block text-xs text-[var(--stone)]"
            >
              Campaign context
            </label>
            <select
              id="ask-context"
              aria-label="Campaign context"
              value={campaign}
              onChange={(e) => onCampaign(e.target.value)}
              className="w-full rounded-lg bg-[var(--mist)] p-2 text-sm"
            >
              <option value="">Whole workspace</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            <div className="mt-3 text-xs text-[var(--stone)]">
              {mcpConnected ? (
                'Klaviyo MCP connected'
              ) : owner ? (
                <a
                  className="text-[var(--forest)] underline"
                  href="/api/v1/klaviyo-mcp/connect"
                >
                  Connect Klaviyo MCP
                </a>
              ) : (
                'Your workspace owner can connect additional Klaviyo tools.'
              )}
            </div>
          </div>
        ) : null}
      </form>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-2 text-[11px] text-[var(--stone)]">
        <span>Enter to send · Shift + Enter for a new line</span>
        {chat && campaigns.length ? (
          <>
            <button
              type="button"
              onClick={() => setActionsOpen(true)}
              className="rounded px-1 py-1 hover:text-[var(--ink)]"
              aria-haspopup="dialog"
            >
              Campaign actions
            </button>
            <Modal
              open={actionsOpen}
              onClose={() => setActionsOpen(false)}
              title="Propose a campaign change"
              subtitle="Inspect the proposal before confirming it."
              size="sm"
              cancelLabel="Done"
            >
              <GrosButton label="Propose change" fields={{ kind: 'ask', chat }}>
                <Choice
                  id="action-campaign"
                  label="Campaign"
                  name="campaign"
                  required
                  defaultValue={campaign}
                  options={[
                    { value: '', label: 'Choose a campaign' },
                    ...campaigns.map((c) => ({ value: c.id, label: c.title }))
                  ]}
                />
                <Choice
                  id="action-request"
                  label="Request"
                  name="intent"
                  value={intent}
                  onChange={setIntent}
                  options={[
                    { value: 'edit_goal', label: 'Change the goal' },
                    ...(references.length
                      ? [
                          {
                            value: 'select_reference',
                            label: 'Use a reference'
                          }
                        ]
                      : []),
                    ...(owner
                      ? [
                          { value: 'schedule', label: 'Schedule the campaign' },
                          { value: 'cancel', label: 'Cancel the campaign' }
                        ]
                      : [])
                  ]}
                />
                {intent === 'edit_goal' ? (
                  <TextBox
                    id="action-goal"
                    label="New goal"
                    name="value"
                    rows={2}
                  />
                ) : intent === 'select_reference' ? (
                  <Choice
                    id="action-reference"
                    label="Reference"
                    name="value"
                    required
                    defaultValue=""
                    options={[
                      { value: '', label: 'Choose a reference' },
                      ...references.map((r) => ({
                        value: r.id,
                        label: r.subject
                      }))
                    ]}
                  />
                ) : (
                  <input type="hidden" name="value" value="" />
                )}
                <TextBox
                  id="action-question"
                  label="Change request"
                  name="question"
                  rows={2}
                />
              </GrosButton>
            </Modal>
          </>
        ) : null}
      </div>
    </div>
  )
}
