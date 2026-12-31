import type { ChatTool } from './editor-chat'
import type { EditorTab } from './panel'

/** Where each thing that stops going live is fixed, by its field. */
const fixTabs: Record<string, EditorTab> = {
  offer: 'offer',
  origins: 'rules',
  list: 'rules',
  display: 'rules',
  privacyUrl: 'rules',
  consentText: 'rules',
  smsConsentText: 'rules'
}
export const fixTab = (field: string): EditorTab => fixTabs[field] ?? 'words'

/** GROS fills these by itself on the way to going live, when it can. */
export const filledByGros = ['origins', 'list', 'privacyUrl']

/** The part each control of the chat opens. */
export const toolTabs: Record<ChatTool, EditorTab> = {
  text: 'words',
  success: 'words',
  offer: 'offer',
  photo: 'look',
  style: 'look',
  setup: 'rules',
  teaser: 'rules'
}

export const partLabels: Record<EditorTab, string> = {
  results: 'Results',
  chat: 'Chat',
  words: 'Words',
  offer: 'Offer',
  look: 'Look',
  rules: 'Rules'
}
