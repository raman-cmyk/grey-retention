'use server'
import { after } from 'next/server'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { turnRpc } from './turn-store'
import { runGrosTurn } from './worker'
import { packQuestion, questionLimit } from './message-context'

const inputSchema = z
  .object({
    chat: z.uuid().nullable(),
    request: z.uuid(),
    question: z.string().trim().min(1).max(questionLimit),
    context: z.string().trim().max(questionLimit).optional(),
    campaign: z.uuid().nullable(),
    attachments: z.array(z.uuid()).max(5).default([])
  })
  .strict()
export type AgentReply = { error: string } | { chat: string; turn: string }
/** Save intent before any model or provider call; retries reuse the turn. */
export async function askAssistant(input: unknown): Promise<AgentReply> {
  const ctx = await requireRequestContext('client')
  const parsed = inputSchema.safeParse(input)
  if (!parsed.success)
    return { error: 'Write a question of up to 5,000 characters.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Sign in to save your conversation.' }
  const v = parsed.data
  const r = await turnRpc(db)(
    v.attachments.length ? 'begin_gros_turn_with_files' : 'begin_gros_turn',
    {
      t: ctx.tenantId,
      request: v.request,
      question: packQuestion(v.question, v.context),
      chat: v.chat ?? undefined,
      campaign: v.campaign ?? undefined,
      ...(v.attachments.length ? { files: v.attachments } : {})
    }
  )
  const result = z.object({ id: z.uuid(), chat: z.uuid() }).safeParse(r.data)
  if (r.error || !result.success)
    return {
      error:
        r.error?.code === '42501'
          ? 'This conversation or campaign is not available to you.'
          : r.error?.code === '23514'
            ? 'Let the current reply finish, or wait a minute before asking again.'
            : 'Your question could not be saved. It is still here; try again.'
    }
  const saved = result.data
  after(async () => {
    const service = createServiceClient()
    if (service) await runGrosTurn(service, saved.id)
  })
  return { chat: saved.chat, turn: saved.id }
}
