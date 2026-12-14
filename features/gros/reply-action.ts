'use server'

import { revalidatePath } from 'next/cache'
import { formatBrandDateTime } from '@/lib/brand-time'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { listEmailResults } from '@/features/klaviyo/results/read'
import { resultLine } from '@/features/klaviyo/results/read-model'
import { answerSchema } from './answer'
import { workspaceAnswer } from './workspace-answer'

const inputSchema = z.object({
  chat: z.uuid().nullable(),
  request: z.uuid(),
  question: z.string().trim().min(1).max(5000),
  campaign: z.uuid().nullable()
})
export type ReplyResult = { error: string } | { chat: string; body: string }

export async function askWorkspace(input: unknown): Promise<ReplyResult> {
  const context = await requireRequestContext('client')
  const parsed = inputSchema.safeParse(input)
  if (!parsed.success)
    return { error: 'Write a question of up to 5,000 characters.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Sign in to a workspace to save your conversation.' }
  const v = parsed.data
  try {
    if (v.chat) {
      const chat = await db
        .from('conversations')
        .select('id')
        .eq('tenant_id', context.tenantId)
        .eq('id', v.chat)
        .maybeSingle()
      if (chat.error || !chat.data)
        return { error: 'This conversation is not available to you.' }
    }
    const [campaigns, results, connection] = await Promise.all([
      db
        .from('campaigns')
        .select('id,title,goal,delivery_state,copy_state,calendar_state')
        .eq('tenant_id', context.tenantId)
        .is('superseded_by_plan', null)
        .order('created_at', { ascending: false })
        .limit(25),
      listEmailResults(db, context.tenantId, 50).catch(() => null),
      db
        .from('workspace_connections')
        .select('account_currency')
        .eq('tenant_id', context.tenantId)
        .eq('provider', 'klaviyo')
        .maybeSingle()
    ])
    if (campaigns.error)
      return {
        error:
          'I couldn’t read your workspace. Your question is still here; try again.'
      }
    if (v.campaign && !campaigns.data.some((c) => c.id === v.campaign))
      return {
        error:
          'That campaign is no longer available in this view. Choose another context.'
      }
    const currency = connection.error
      ? null
      : (connection.data?.account_currency ?? null)
    const checkedAt = results
      ?.map((r) => r.checkedAt)
      .filter((x): x is string => !!x)
      .sort()
      .at(-1)
    const body = JSON.stringify(
      answerSchema.parse(
        workspaceAnswer(v.question, {
          campaigns: campaigns.data,
          results: results?.map(resultLine) ?? null,
          currency: currency && /^[A-Z]{3}$/.test(currency) ? currency : null,
          checkedAt: checkedAt
            ? formatBrandDateTime(checkedAt, context.timezone)
            : null,
          selected: v.campaign
        })
      )
    )
    if (body.length > 8000)
      return { error: 'This answer is too large. Ask about a single campaign.' }
    const saved = await db.rpc('save_gros_read_reply', {
      t: context.tenantId,
      chat: v.chat ?? undefined,
      request: v.request,
      question: v.question,
      answer: body,
      title: Array.from(v.question.split(/\r?\n/)[0] ?? v.question)
        .slice(0, 80)
        .join('')
    })
    if (saved.error || !saved.data)
      return {
        error:
          saved.error?.code === '42501'
            ? 'This conversation is not available to you.'
            : saved.error?.code === '23514'
              ? 'This chat is archived or you have sent too many questions. Start a new chat, or wait a minute.'
              : 'Your reply could not be saved. Your question is still here; try again.'
      }
    // A replay must show the original persisted snapshot, even if data changed.
    const reply = await db
      .from('chat_messages')
      .select('body')
      .eq('tenant_id', context.tenantId)
      .eq('conversation_id', saved.data)
      .eq('actor_id', context.userId)
      .eq('role', 'assistant')
      .eq('evidence->>request', v.request)
      .eq('evidence->>source', 'workspace_read')
      .single()
    if (reply.error || !reply.data)
      return {
        error:
          'The reply was saved but could not be opened. Try again to recover it.'
      }
    revalidatePath('/gros')
    return { chat: saved.data, body: reply.data.body }
  } catch {
    return {
      error:
        'GROS couldn’t finish this reply. Your question is still here; try again.'
    }
  }
}
