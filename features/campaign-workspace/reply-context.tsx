'use client'
import { createContext } from 'react'
export const CampaignReplyContext = createContext<
  ((text: string, context?: string) => void) | null
>(null)
