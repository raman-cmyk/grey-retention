'use client'
import type { Route } from 'next'
import { X } from 'lucide-react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { CampaignChatUi } from '@/features/campaign-workspace/chat-ui'
import { InlineCampaignWork } from '@/features/campaign-workspace/inline-work'
import { EmailDraft } from './answer-body'
import type { BesideItem } from './beside'

/** CHAT-ROOM-001: the big thing of Ask GROS, left of the chat. */
export function BesidePanel({
  item,
  chat,
  working,
  onReply,
  onClose
}: {
  item: BesideItem
  /** The chat of a plan the owner can approve. */
  chat?: string
  working: boolean
  onReply: (text: string) => void
  onClose: () => void
}) {
  return (
    <div className="gros-beside">
      <div className="gros-beside-bar">
        <p>{item.label}</p>
        {item.kind === 'saved' ? (
          <Link href={`/gros/work/${item.work.id}` as Route}>
            Open full page
          </Link>
        ) : null}
        <button type="button" aria-label="Close" onClick={onClose}>
          <X size={20} aria-hidden />
        </button>
      </div>
      {item.kind === 'saved' ? (
        <InlineCampaignWork key={item.message} id={item.work.id} />
      ) : item.kind === 'plan' ? (
        <CampaignChatUi
          key={item.message}
          ui={item.plan}
          chat={chat}
          approved={item.approved}
          reply={onReply}
          disabled={working}
        />
      ) : (
        <EmailDraft draft={item.draft} />
      )}
    </div>
  )
}
