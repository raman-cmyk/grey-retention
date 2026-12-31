import { describe, expect, it, vi } from 'vitest'
import { adminPictures } from './admin-pictures'
import { COMPILER_VERSION, compileTemplate, parseSchema } from './compile'
import { withVersions, type TemplateSummary } from './data'
import { libraryStyles } from './samples/library'

vi.mock('server-only', () => ({}))

/** POP-LIB-100: which version of a style the library shows, and its picture. */

const style = libraryStyles[0]!
const schema = parseSchema(style.schema)
const compiled = compileTemplate({ html: style.html, css: style.css, schema })

const template = (
  id: string,
  more: Partial<TemplateSummary> = {}
): TemplateSummary => ({
  id,
  slug: id,
  title: id,
  description: 'A game',
  category: 'Game',
  tags: [],
  coverUrl: null,
  status: 'published',
  latestVersion: 1,
  publishedVersion: 1,
  updatedAt: '2026-12-30T00:00:00Z',
  ...more
})
const row = (id: string, version: number, compiler = COMPILER_VERSION) => ({
  template_id: id,
  version,
  source_html: style.html,
  source_css: style.css,
  schema: style.schema,
  compiled: compiler === COMPILER_VERSION ? compiled.compiled : null,
  compiler_version: compiler,
  issues: [],
  note: `v${version}`,
  created_at: '2026-12-30T00:00:00Z'
})

/** Answers like the database: only the asked columns, ids and versions. */
function fakeDb(rows: ReturnType<typeof row>[]) {
  const reads: { columns: string; ids: string[] }[] = []
  const db = {
    from: () => ({
      select: (columns: string) => ({
        in: (_: string, ids: string[]) => ({
          in: async (_: string, versions: number[]) => {
            reads.push({ columns, ids })
            return {
              data: rows
                .filter(
                  (r) =>
                    ids.includes(r.template_id) && versions.includes(r.version)
                )
                .map((r) =>
                  Object.fromEntries(
                    Object.entries(r).filter(([k]) =>
                      columns.split(',').includes(k)
                    )
                  )
                ),
              error: null
            }
          }
        })
      })
    })
  }
  return { db: db as never, reads }
}

describe('the version a style shows', () => {
  it('is the published one, or the newest of a draft', async () => {
    const { db } = fakeDb([
      row('live', 1),
      row('live', 2),
      row('draft', 1),
      row('draft', 2)
    ])
    const shown = await withVersions(db, [
      template('live', { latestVersion: 2 }),
      template('draft', {
        status: 'draft',
        latestVersion: 2,
        publishedVersion: null
      })
    ])
    expect(shown.map((s) => s.version.note)).toEqual(['v1', 'v2'])
  })

  it('reads the source only for a design from an older compiler', async () => {
    const { db, reads } = fakeDb([row('new', 1), row('old', 1, 1)])
    const shown = await withVersions(db, [template('new'), template('old')])
    expect(shown[1]!.version.compiled).toEqual(compiled.compiled)
    expect(reads.map((r) => r.ids)).toEqual([['new', 'old'], ['old']])
    expect(reads[0]!.columns).not.toContain('source_html')
  })

  it('reads a large library in parts', async () => {
    const ids = Array.from({ length: 250 }, (_, i) => `t${i}`)
    const { db, reads } = fakeDb(ids.map((id) => row(id, 1)))
    const shown = await withVersions(
      db,
      ids.map((id) => template(id))
    )
    expect(shown).toHaveLength(250)
    expect(reads.map((r) => r.ids.length)).toEqual([100, 100, 50])
  })
})

describe('the admin’s pictures', () => {
  it('draws each style, and keeps one without a version', async () => {
    const { db } = fakeDb([row('live', 1)])
    const [live, empty] = await adminPictures(db, [
      template('live'),
      template('empty', {
        status: 'draft',
        latestVersion: 0,
        publishedVersion: null
      })
    ])
    expect(live).toMatchObject({ title: 'live', kind: 'game' })
    expect(live!.picture).toContain('Spin to win')
    expect(empty).toMatchObject({ status: 'draft', picture: '' })
  })
})
