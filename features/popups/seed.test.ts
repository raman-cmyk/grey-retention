import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { COMPILER_VERSION, compileTemplate, parseSchema } from './compile'
import { askFirstCss, askFirstHtml } from './samples/ask-first'
import { nineCardCss, nineCardHtml } from './samples/nine-card'

// The migration seeds the owner's nine-card example. Its stored source must
// be the example verbatim, and its stored compiled version must be exactly
// what today's compiler makes from that source and mapping.
const sql = readFileSync(
  join(process.cwd(), 'supabase/migrations/20260914090125_popup_library.sql'),
  'utf8'
)
const quoted = [...sql.matchAll(/\$seed\$([\s\S]*?)\$seed\$/g)].map(
  (m) => m[1]!
)

describe('the seeded nine-card template', () => {
  it('stores the supplied HTML and CSS verbatim', () => {
    expect(quoted[0]).toBe(nineCardHtml)
    expect(quoted[1]).toBe(nineCardCss)
  })

  it('stores what the compiler makes from it', () => {
    const schema = parseSchema(JSON.parse(quoted[2]!))
    const { compiled, issues } = compileTemplate({
      html: nineCardHtml,
      css: nineCardCss,
      schema
    })
    expect(JSON.parse(quoted[3]!)).toEqual(compiled)
    expect(JSON.parse(quoted[4]!)).toEqual(issues)
    expect(sql).toContain(
      `::jsonb, ${COMPILER_VERSION}, $seed$[{"severity":"note"`
    )
  })

  it('says 10% off on every card in the example (an example, not an offer)', () => {
    expect(nineCardHtml.match(/mc-pct">10%</g)).toHaveLength(9)
  })
})

// The questions migration seeds the "Ask first" style the same way.
const askSql = readFileSync(
  join(process.cwd(), 'supabase/migrations/20260914090126_popup_questions.sql'),
  'utf8'
)
const askQuoted = [...askSql.matchAll(/\$seed\$([\s\S]*?)\$seed\$/g)].map(
  (m) => m[1]!
)

describe('the seeded Ask first template', () => {
  it('stores its HTML and CSS verbatim, with no interaction of its own', () => {
    expect(askQuoted[0]).toBe(askFirstHtml)
    expect(askQuoted[1]).toBe(askFirstCss)
    expect(JSON.parse(askQuoted[3]!).interaction).toEqual({ kind: 'none' })
  })

  it('stores what the compiler makes from it', () => {
    const schema = parseSchema(JSON.parse(askQuoted[2]!))
    const { compiled, issues } = compileTemplate({
      html: askFirstHtml,
      css: askFirstCss,
      schema
    })
    expect(JSON.parse(askQuoted[3]!)).toEqual(compiled)
    expect(JSON.parse(askQuoted[4]!)).toEqual(issues)
    expect(askSql).toContain(`::jsonb, ${COMPILER_VERSION}, $seed$[]$seed$`)
  })
})
