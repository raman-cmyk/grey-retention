import { z } from 'zod'

/**
 * BRAND-RULES-001: a hard rule as the model reports it. Apart from the
 * instructions (`./rules`): the browser reads these shapes too.
 */
export const ruleHeardSchema = z.object({
  kind: z.enum(['do', 'dont']),
  rule: z.string().min(5).max(200),
  /** Exact words no email may hold; code refuses them. */
  words: z.array(z.string().max(80)).max(5),
  because: z.enum(['said_always', 'said_again']),
  quote: z.string().min(2).max(300),
  earlier_quote: z.string().max(300).nullable()
})
/** An odd offer never costs the owner his answer. */
export const ruleHeard = ruleHeardSchema.nullable().catch(null)
export type RuleHeard = z.infer<typeof ruleHeardSchema>

/** The same field for a hand-written JSON schema. */
export const ruleHeardJson = {
  anyOf: [
    {
      type: 'object',
      required: ['kind', 'rule', 'words', 'because', 'quote', 'earlier_quote'],
      additionalProperties: false,
      properties: {
        kind: { type: 'string', enum: ['do', 'dont'] },
        rule: { type: 'string' },
        words: { type: 'array', items: { type: 'string' } },
        because: { type: 'string', enum: ['said_always', 'said_again'] },
        quote: { type: 'string' },
        earlier_quote: { type: ['string', 'null'] }
      }
    },
    { type: 'null' }
  ]
}
