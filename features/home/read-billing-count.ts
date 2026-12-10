'use server'

import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import {
  klaviyoMode,
  revisionOk
} from '@/features/klaviyo/connections/live-klaviyo'
import { getServerEnvironment } from '@/lib/env/server'
import { klaviyoClient } from '@/lib/providers/klaviyo/client'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'

const billingCount = z.object({
  data: z.object({
    type: z.literal('billing-usage'),
    id: z.literal('active_profiles'),
    attributes: z.object({
      unit: z.literal('profiles'),
      usage_used: z.number().int().min(0).max(999_999_999)
    })
  })
})

/** Reads a single billing meter from the owner's existing Klaviyo connection. */
export async function readBillingCount(): Promise<number | null> {
  const context = await requireRequestContext('client')
  if (
    context.tenantRole !== 'owner' ||
    getServerEnvironment().ADAPTER_MODE !== 'real' ||
    klaviyoMode() !== 'live' ||
    !revisionOk()
  )
    return null

  try {
    const member = await createClient()
    if (!member) return null
    const connection = await member
      .from('workspace_connections')
      .select('mode,status')
      .eq('tenant_id', context.tenantId)
      .eq('provider', 'klaviyo')
      .maybeSingle()
    if (
      connection.error ||
      connection.data?.mode !== 'live' ||
      connection.data.status !== 'connected'
    )
      return null

    const key = await createServiceClient()?.rpc('klaviyo_api_key', {
      t: context.tenantId
    })
    if (!key?.data || key.error) return null
    const response = await klaviyoClient(key.data, {
      maxWaits: 0,
      timeoutMs: 5000
    }).get('/api/billing-usage/active_profiles', 'usage:read')
    const parsed = billingCount.safeParse(response)
    return parsed.success ? parsed.data.data.attributes.usage_used : null
  } catch {
    return null
  }
}
