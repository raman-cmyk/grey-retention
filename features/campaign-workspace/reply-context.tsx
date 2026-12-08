'use client'
import { createContext } from 'react'
export const CampaignReplyContext = createContext<
  ((text: string) => void) | null
>(null)
