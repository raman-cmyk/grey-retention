import type { SlotKey } from './map'
import {
  storeTemplates,
  templateLibrary,
  type FlowTemplate
} from './template-library'

export type { FlowTemplate, TemplateMessage } from './template-library'

/**
 * FLOW-105: the flows an owner can browse. Each is a recipe GROS can build,
 * and its messages come from that recipe. FLOW-115: some have a second
 * version with texts beside the emails. FLOW-TEMPLATES-001: these are GROS's
 * originals; what admins changed or added comes from `readTemplates`.
 */
export const templates: FlowTemplate[] = storeTemplates(templateLibrary())

export const templateOf = (key: string, list = templates) =>
  list.find((t) => t.key === key) ?? null

/** What a place on the journey could send: one with emails only, if any. */
export const templateFor = (slot: SlotKey, list = templates) => {
  const here = list.filter((t) => t.slot === slot)
  return here.find((t) => !t.texts) ?? here[0] ?? null
}
