// @vitest-environment node
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { agentEntries } from './agents'

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? files(join(dir, entry.name))
      : /\.tsx?$/.test(entry.name) && !/\.(test|browser|d)\./.test(entry.name)
        ? [join(dir, entry.name)]
        : []
  )

/** Exercise the release guard on real source and on missing-registration cases. */
function inspectSource(file: string, text: string, registered: Set<string>) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const constants = new Map<string, ts.Expression>()
  for (const statement of source.statements) {
    if (
      !ts.isVariableStatement(statement) ||
      !(statement.declarationList.flags & ts.NodeFlags.Const)
    )
      continue
    for (const declaration of statement.declarationList.declarations)
      if (ts.isIdentifier(declaration.name) && declaration.initializer)
        constants.set(declaration.name.text, declaration.initializer)
  }
  const literal = (
    node: ts.Expression | undefined,
    seen = new Set<string>()
  ): string | null => {
    if (!node) return null
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      return node.text
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node))
      return literal(node.expression, seen)
    if (!ts.isIdentifier(node) || seen.has(node.text)) return null
    seen.add(node.text)
    return literal(constants.get(node.text), seen)
  }
  const propertyName = (name: ts.PropertyName | undefined) =>
    name && (ts.isIdentifier(name) || ts.isStringLiteral(name))
      ? name.text
      : name?.getText(source)
  const agents = new Set<string>(),
    direct = new Set<string>(),
    errors: string[] = []
  const visit = (node: ts.Node) => {
    if (ts.isObjectLiteralExpression(node)) {
      const props = new Map(
        node.properties
          .filter(ts.isPropertyAssignment)
          .map((p) => [propertyName(p.name), p.initializer])
      )
      const names = new Set(node.properties.map((p) => propertyName(p.name)))
      if (
        ['name', 'version', 'instructions', 'purpose'].every((key) =>
          names.has(key)
        )
      ) {
        const variant = props.get('promptKey'),
          name = props.get('name')
        const key = literal(variant) ?? literal(name)
        if (!key)
          errors.push(
            `${file}: agent needs a stable template key and library coverage`
          )
        else {
          agents.add(key)
          if (!registered.has(key))
            errors.push(`${file}: missing agent template ${key}`)
        }
      }
      if (names.has('system') && names.has('user')) {
        const reference = props.get('prompt')
        const fields =
          reference && ts.isObjectLiteralExpression(reference)
            ? new Map(
                reference.properties
                  .filter(ts.isPropertyAssignment)
                  .map((p) => [propertyName(p.name), p.initializer])
              )
            : null
        const key = literal(fields?.get('key'))
        if (!key || !fields?.has('version'))
          errors.push(
            `${file}: direct AI request needs a versioned library template`
          )
        else {
          direct.add(key)
          if (!registered.has(key))
            errors.push(`${file}: unknown direct template ${key}`)
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return { agents, direct, errors }
}

describe('every AI feature ships its prompt library integration', () => {
  it('keeps every template editable, documented and linked to real source files', () => {
    expect(agentEntries.length).toBeGreaterThan(0)
    expect(new Set(agentEntries.map((entry) => entry.key)).size).toBe(
      agentEntries.length
    )
    for (const entry of agentEntries) {
      expect(entry.instructions?.length, entry.key).toBeGreaterThanOrEqual(20)
      expect(entry.locked, entry.key).toBeNull()
      expect(entry.guide?.when, entry.key).toBeTruthy()
      expect(entry.guide?.inputs.length, entry.key).toBeGreaterThan(0)
      expect(entry.guide?.output, entry.key).toBeTruthy()
      expect(entry.guide?.context, entry.key).toBeTruthy()
      expect(entry.guide?.sources.length, entry.key).toBeGreaterThan(0)
      for (const file of entry.guide!.sources)
        expect(existsSync(file), file).toBe(true)
    }
  })
  it('automatically discovers source agents and direct templates without a fixed catalog size', () => {
    const registered = new Set(agentEntries.map((entry) => entry.key)),
      agents = new Set<string>(),
      direct = new Set<string>(),
      errors: string[] = []
    for (const file of [...files('features'), ...files('lib')]) {
      if (file.includes('/golden/') || file === 'features/agents/runtime.ts')
        continue
      const found = inspectSource(file, readFileSync(file, 'utf8'), registered)
      for (const key of found.agents) agents.add(key)
      for (const key of found.direct) direct.add(key)
      errors.push(...found.errors)
    }
    expect(errors).toEqual([])
    expect(agents.size).toBeGreaterThan(20)
    expect(direct.size).toBeGreaterThan(0)
  })
  it('rejects a new agent or critique variant omitted from the library', () => {
    const code = `export const agent = {name:'new-planner',version:'v1',instructions:'Plan a sequence.',purpose:'plan'};
      export const critic = {name:'critic',promptKey:'new-critic-variant',version:'v1',instructions:'Check it.',purpose:'review'};`
    const result = inspectSource(
      'features/new-ai.ts',
      code,
      new Set(['critic'])
    )
    expect(result.errors).toEqual([
      'features/new-ai.ts: missing agent template new-planner',
      'features/new-ai.ts: missing agent template new-critic-variant'
    ])
  })
  it('rejects missing and unknown direct references instead of accepting a display-only entry', () => {
    const code = `const missing={system:'Write.',user:data};
      const unknown={system:'Write.',user:data,prompt:{key:'not-in-library',version:'v1'}};`
    expect(
      inspectSource('features/new-request.ts', code, new Set()).errors
    ).toEqual([
      'features/new-request.ts: direct AI request needs a versioned library template',
      'features/new-request.ts: unknown direct template not-in-library'
    ])
  })
  it('allows new templates as soon as their feature includes the matching library entries', () => {
    const code = `const next={name:'next-ai',version:'v1',instructions:'Write useful copy.',purpose:'copy'};
      const request={system:'Analyze.',user:data,prompt:{key:'next-analysis',version:'v1'}};`
    expect(
      inspectSource(
        'features/next.ts',
        code,
        new Set(['next-ai', 'next-analysis'])
      ).errors
    ).toEqual([])
  })
})
