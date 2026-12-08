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
      : entry.name.endsWith('.ts') && !/\.(test|browser)\./.test(entry.name)
        ? [join(dir, entry.name)]
        : []
  )

describe('prompt library coverage', () => {
  it('documents every entry and points at real source files', () => {
    expect(agentEntries.length).toBe(25)
    for (const entry of agentEntries) {
      expect(entry.instructions?.length, entry.key).toBeGreaterThanOrEqual(20)
      expect(entry.locked, entry.key).toBeNull()
      expect(entry.guide?.when, entry.key).toBeTruthy()
      expect(entry.guide?.inputs.length, entry.key).toBeGreaterThan(0)
      expect(entry.guide?.output, entry.key).toBeTruthy()
      for (const file of entry.guide!.sources)
        expect(existsSync(file), file).toBe(true)
    }
  })
  it('requires a registered template reference on every direct AI request builder', () => {
    const directFiles: string[] = []
    for (const file of files('features')) {
      if (file.includes('/golden/') || file === 'features/agents/runtime.ts')
        continue
      const source = ts.createSourceFile(
        file,
        readFileSync(file, 'utf8'),
        ts.ScriptTarget.Latest,
        true
      )
      const visit = (node: ts.Node) => {
        if (ts.isObjectLiteralExpression(node)) {
          const names = new Set(
            node.properties.map((p) => p.name?.getText(source))
          )
          if (names.has('system') && names.has('user')) {
            directFiles.push(file)
            expect(
              names.has('prompt'),
              `Unregistered direct prompt in ${file}`
            ).toBe(true)
          }
        }
        ts.forEachChild(node, visit)
      }
      visit(source)
    }
    expect(new Set(directFiles).size).toBe(4)
  })
  it('registers every statically named agent definition, including prompt variants', () => {
    const registered = new Set(agentEntries.map((entry) => entry.key))
    const discovered = new Set<string>()
    for (const file of files('features')) {
      if (file.includes('/golden/')) continue
      const source = ts.createSourceFile(
        file,
        readFileSync(file, 'utf8'),
        ts.ScriptTarget.Latest,
        true
      )
      const visit = (node: ts.Node) => {
        if (ts.isObjectLiteralExpression(node)) {
          const props = new Map(
            node.properties
              .filter(ts.isPropertyAssignment)
              .map((property) => [
                property.name.getText(source),
                property.initializer
              ])
          )
          if (
            ['name', 'version', 'instructions', 'purpose'].every((key) =>
              props.has(key)
            )
          ) {
            const key = props.get('promptKey') ?? props.get('name')
            if (key && ts.isStringLiteral(key)) discovered.add(key.text)
          }
        }
        ts.forEachChild(node, visit)
      }
      visit(source)
    }
    expect(discovered.size).toBeGreaterThanOrEqual(20)
    for (const key of discovered)
      expect(registered.has(key), `Missing agent: ${key}`).toBe(true)
  })
})
