import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import type { Database } from '@/lib/supabase/database.types'
import { confirmedSteps, type ConfirmedStep } from './flow-model'

/**
 * What the owner chose in setup (ONB-NEW-001, migration 20261230190000):
 * how his text emails read, where his brand is going, and products never to
 * promote. Read by the letter writer, the planner and the catalog; no saved
 * choice changes nothing.
 */
export const letterChoiceSchema = z
  .object({
    /** A personal note, a quick update or a story. */
    feel: z.enum(['note', 'update', 'story']),
    signer: z.enum(['founder', 'team']),
    /** How the letter sends people to the store. */
    link: z.enum(['text', 'button']),
    logo: z.boolean(),
    photo: z.boolean(),
    ps: z.boolean()
  })
  .strict()
export type LetterChoice = z.infer<typeof letterChoiceSchema>

export const defaultLetter: LetterChoice = {
  feel: 'note',
  signer: 'founder',
  link: 'text',
  logo: false,
  photo: false,
  ps: true
}

const emails = z.number().int().min(0).max(10)
export const directionSchema = z
  .object({
    /** Out of every 10 emails, how many are of each kind. */
    mix: z
      .object({
        offer: emails,
        product: emails,
        education: emails,
        story: emails
      })
      .strict()
      .refine(
        (m) => m.offer + m.product + m.education + m.story === 10,
        'The mix is ten emails.'
      ),
    /** What matters most a year from now. */
    goal: z.enum(['new', 'loyal', 'bigger', 'known']),
    /** What to do when sales are slow for a month. */
    slow: z.enum(['stay', 'offers'])
  })
  .strict()
export type Direction = z.infer<typeof directionSchema>

export const defaultDirection: Direction = {
  mix: { offer: 0, product: 5, education: 0, story: 5 },
  goal: 'loyal',
  slow: 'stay'
}

export type SetupChoices = {
  confirmed: ConfirmedStep[]
  letter: LetterChoice | null
  direction: Direction | null
}
export type ProductChoice = 'never' | 'sold_out_ok'

type Db = SupabaseClient<Database>

/** The two tables, typed here until the generated types are refreshed. */
type ChoiceDatabase = {
  public: {
    Tables: {
      setup_choices: {
        Row: { tenant_id: string } & Record<
          `${ConfirmedStep}_at`,
          string | null
        > & { letter: unknown; direction: unknown }
        Insert: never
        Update: never
        Relationships: []
      }
      sold_out_promotions: {
        Row: { tenant_id: string; product_id: string }
        Insert: never
        Update: never
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: {
      save_setup_choice: {
        Args: { t: string; step: ConfirmedStep; answer?: unknown }
        Returns: undefined
      }
      save_setup_product_choice: {
        Args: { t: string; product: string; p_choice: ProductChoice | null }
        Returns: undefined
      }
    }
  }
}
export const choicesDb = (db: Db) =>
  db as unknown as SupabaseClient<ChoiceDatabase>

/** A stored answer that no longer fits its shape counts as none. */
const stored = <T>(schema: z.ZodType<T>, value: unknown): T | null => {
  const read = schema.safeParse(value)
  return read.success ? read.data : null
}

/** The workspace's setup choices; throws when they cannot be read. */
export async function readSetupChoices(
  db: Db,
  tenantId: string
): Promise<SetupChoices> {
  const { data, error } = await choicesDb(db)
    .from('setup_choices')
    .select(
      'products_at,customers_at,angles_at,words_at,growth_at,letter,direction'
    )
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) throw error
  return {
    confirmed: confirmedSteps.filter((step) => !!data?.[`${step}_at`]),
    letter: stored(letterChoiceSchema, data?.letter),
    direction: stored(directionSchema, data?.direction)
  }
}

/**
 * The sold out products the owner promotes anyway, by product id. A product
 * he never promotes is `hiddenReason: 'owner_hidden'` in the catalog itself.
 */
export async function readSoldOutPromotions(
  db: Db,
  tenantId: string
): Promise<Set<string>> {
  const { data, error } = await choicesDb(db)
    .from('sold_out_promotions')
    .select('product_id')
    .eq('tenant_id', tenantId)
    .limit(1000)
  if (error) throw error
  return new Set((data ?? []).map((row) => row.product_id))
}
