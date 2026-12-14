'use server'

import { z } from 'zod'
import { revalidatePath } from 'next/cache'
import type { ActionResult } from '@/components/gros/action'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import {
  designReasoning,
  designSteps,
  designStepWords
} from '@/features/ai/design-models'
import { isGeminiModel } from '@/lib/providers/gemini-pricing'
import { refusal } from './words'

type Rpc = (
  fn: string,
  args: Record<string, unknown>
) => PromiseLike<{ error: { code?: string; message?: string } | null }>

const text = (form: FormData, key: string) => {
  const v = form.get(key)
  return typeof v === 'string' ? v : ''
}

async function superRpc(): Promise<Rpc | null> {
  const context = await requireRequestContext('admin')
  if (context.adminRole !== 'super_admin') return null
  if (process.env.AUTH_MODE === 'demo') return null
  const db = await createClient()
  return db ? (db.rpc.bind(db) as unknown as Rpc) : null
}

const done = () => {
  revalidatePath('/admin/ai')
  revalidatePath('/admin/log')
}

/**
 * PHOTO-TAG-001: chooses the model and thinking level of one design step,
 * or `default` to go back to the default. Super admins only; the database
 * checks again and logs the change.
 */
export async function setDesignStepModel(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const v = z
    .object({
      step: z.enum(designSteps),
      model: z
        .string()
        .refine((m) => m === 'default' || isGeminiModel(m), 'Choose a model.'),
      reasoning: z.enum(designReasoning, 'Choose how much it thinks.'),
      reason: z.string().trim().min(3, 'Say why in a few words.').max(300)
    })
    .safeParse({
      step: text(form, 'step'),
      model: text(form, 'model'),
      reasoning: text(form, 'reasoning'),
      reason: text(form, 'reason')
    })
  if (!v.success)
    return { error: v.error.issues[0]?.message ?? 'Check the choice.' }
  const rpc = await superRpc()
  if (!rpc) return { error: 'Only a signed-in super admin can change models.' }
  const back = v.data.model === 'default'
  const { error } = await rpc('admin_set_ai_step_model', {
    step: v.data.step,
    model: back ? null : v.data.model,
    reasoning: back ? null : v.data.reasoning,
    reason: v.data.reason
  })
  if (error) return { error: refusal(error) }
  done()
  const label = designStepWords[v.data.step].label
  return {
    message: back
      ? `${label} is back on its default model.`
      : `${label} now uses ${v.data.model} (${v.data.reasoning} thinking) from its next run.`
  }
}

/** The most one reference design may spend on AI ($0.25 to $20). */
export async function setDesignAllowance(
  _: ActionResult,
  form: FormData
): Promise<ActionResult> {
  const v = z
    .object({
      dollars: z.coerce
        .number('Write the allowance in dollars, such as 3.00.')
        .min(0.25, 'The allowance is at least $0.25.')
        .max(20, 'The allowance is at most $20.'),
      reason: z.string().trim().min(3, 'Say why in a few words.').max(300)
    })
    .safeParse({
      dollars: text(form, 'dollars').replace(/[$,\s]/g, ''),
      reason: text(form, 'reason')
    })
  if (!v.success)
    return { error: v.error.issues[0]?.message ?? 'Check the allowance.' }
  const allowance = Math.round(v.data.dollars * 100) * 10_000
  const rpc = await superRpc()
  if (!rpc)
    return { error: 'Only a signed-in super admin can change the allowance.' }
  const { error } = await rpc('admin_set_design_allowance', {
    allowance,
    reason: v.data.reason
  })
  if (error) return { error: refusal(error) }
  done()
  return {
    message: `Saved. One design may now spend up to $${(allowance / 1_000_000).toFixed(2)} on AI.`
  }
}
