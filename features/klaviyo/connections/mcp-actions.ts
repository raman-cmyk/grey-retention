'use server'
import { revalidatePath } from 'next/cache'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { mcpRpc } from '@/features/gros/mcp-connection'
import type { FormResult } from '@/components/ui/action-form'

export async function disconnectKlaviyoMcp(): Promise<FormResult> {
  const ctx = await requireRequestContext('client')
  if (ctx.tenantRole !== 'owner')
    return { error: 'Only the workspace owner can disconnect Klaviyo MCP.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Sign in to manage Klaviyo MCP.' }
  const result = await mcpRpc(db)('disconnect_klaviyo_mcp', { t: ctx.tenantId })
  if (result.error)
    return { error: 'MCP could not disconnect. Reload Settings and try again.' }
  revalidatePath('/settings')
  revalidatePath('/gros')
  return {
    message:
      'MCP access and pending authorizations were removed from GROS. Your Klaviyo API connection is unchanged. In-progress reads may finish.'
  }
}
