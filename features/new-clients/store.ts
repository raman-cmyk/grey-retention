import 'server-only'
import { z } from 'zod'
import { logger } from '@/lib/logger'
import { untyped } from '@/features/popups/data'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { stealEmailDesignSkillName } from '@/features/client-design/skill'
import type { WebsiteMessage } from './website-message'

const skillBucket = 'claude-skills'
export const skillFile = `${stealEmailDesignSkillName}.zip`

/** Saves one message from the website; says if there were too many. */
export async function saveWebsiteMessage(
  message: WebsiteMessage,
  /** The sender's connection, hashed. */
  sender: string
): Promise<'saved' | 'busy' | 'failed'> {
  const db = createServiceClient()
  if (!db) return 'failed'
  const { data, error } = await untyped(db).rpc('save_website_message', {
    message_kind: message.kind,
    sender_name: message.name,
    sender_email: message.email,
    store_website: message.website,
    message_text: message.message,
    sender,
    ...(message.kind === 'demo'
      ? { good_time: message.best_time, zone: message.time_zone }
      : {})
  })
  if (error) {
    // The code only: the message is a person's own words.
    logger.error('Website message not saved', { code: error.code })
    return 'failed'
  }
  return data ? 'saved' : 'busy'
}

const messagesSchema = z.object({
  open: z.number(),
  messages: z.array(
    z.object({
      id: z.uuid(),
      kind: z.enum(['contact', 'demo']),
      name: z.string(),
      email: z.string(),
      website: z.string().nullable(),
      message: z.string().nullable(),
      bestTime: z.string().nullable(),
      timeZone: z.string().nullable(),
      createdAt: z.string(),
      doneAt: z.string().nullable()
    })
  )
})
export type WebsiteMessages = z.infer<typeof messagesSchema>

/** The website's messages, for an admin; null when they could not be read. */
export async function readWebsiteMessages(): Promise<WebsiteMessages | null> {
  const db = await createClient()
  if (!db) return null
  const { data, error } = await untyped(db).rpc('admin_website_messages')
  const read = error ? null : messagesSchema.safeParse(data)
  return read?.success ? read.data : null
}

/** When the design skill was uploaded; null without one, or unreadable. */
export async function skillUploadedAt(): Promise<string | null> {
  const db = createServiceClient()
  if (!db) return null
  const { data } = await db.storage
    .from(skillBucket)
    .list('', { limit: 1, search: skillFile })
  const file = data?.find((f) => f.name === skillFile)
  return file?.updated_at ?? file?.created_at ?? null
}

export async function storeSkill(zip: Buffer) {
  const db = createServiceClient()
  if (!db) return false
  const { error } = await db.storage
    .from(skillBucket)
    .upload(skillFile, zip, { contentType: 'application/zip', upsert: true })
  return !error
}

export async function openSkill() {
  const db = createServiceClient()
  if (!db) return null
  const { data } = await db.storage.from(skillBucket).download(skillFile)
  return data
}
