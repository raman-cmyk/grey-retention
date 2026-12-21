import { z } from 'zod'
import { validateDesignBytes } from '@/features/brand/assets/image-bytes'

export const attachmentAccept =
  '.png,.jpg,.jpeg,.webp,.pdf,.csv,.tsv,.txt,.md,.json,.html'
export const attachmentLimit = 5
export const attachmentTotalBytes = 6 * 1024 * 1024
export const attachmentMaxBytes = 3_000_000
export type ChatAttachment = {
  id: string
  name: string
  mediaType: string
  bytes: number
}
export function parseCsv(text: string, delimiter = ',') {
  const rows: string[][] = []
  let row: string[] = [],
    cell = '',
    quoted = false
  const pushCell = () => {
    if (cell.length > 20000) throw new Error('A CSV cell is too large.')
    row.push(cell)
    cell = ''
    if (row.length > 200) throw new Error('Use at most 200 CSV columns.')
  }
  const pushRow = () => {
    pushCell()
    if (row.some((v) => v !== '')) rows.push(row)
    row = []
    if (rows.length > 50001)
      throw new Error('Use at most 50,000 data rows per CSV.')
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (quoted) quoted = false
      else if (cell === '') quoted = true
      else throw new Error('A CSV quote is misplaced.')
    } else if (c === delimiter && !quoted) pushCell()
    else if ((c === '\n' || c === '\r') && !quoted) {
      if (c === '\r' && text[i + 1] === '\n') i++
      pushRow()
    } else cell += c
  }
  if (quoted) throw new Error('A CSV quoted cell is unfinished.')
  if (cell !== '' || row.length) pushRow()
  const headers = (rows.shift() ?? []).map(
    (v, i) => v.trim() || `Column ${i + 1}`
  )
  if (!headers.length || new Set(headers).size !== headers.length)
    throw new Error('Use distinct CSV column headings.')
  if (headers.some((h) => h.length > 200 || /[\u0000-\u001f]/.test(h)))
    throw new Error(
      'Use column headings of up to 200 characters without line breaks.'
    )
  if (rows.some((r) => r.length !== headers.length))
    throw new Error(
      'CSV rows must have the same number of cells as the header.'
    )
  return { headers, rows }
}
export const numericCell = (text: string) => {
  let value = text
    .trim()
    .replace(/^[£€$]/, '')
    .replace(/%$/, '')
  if (/^\(.+\)$/.test(value)) value = '-' + value.slice(1, -1)
  if (value.includes(',') && !/^-?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(value))
    return null
  value = value.replace(/,/g, '')
  return value !== '' &&
    /^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) &&
    Number.isFinite(Number(value))
    ? Number(value)
    : null
}
const personalColumn = (name: string) =>
  /(^|[_\s])(email|phone|address|name|customer|profile|id)([_\s]|$)/i.test(name)
const numericUnit = (value: string) =>
  value.trim().endsWith('%')
    ? '%'
    : (/^[£€$]/.exec(value.trim())?.[0] ?? 'number')
const mixedUnits = (values: readonly string[]) =>
  new Set(values.filter((v) => numericCell(v) !== null).map(numericUnit)).size >
  1
const finiteTotal = (value: number) => {
  if (!Number.isFinite(value))
    throw new Error('A numeric total is outside the supported range.')
  return value
}
export function csvSummary(text: string, delimiter = ',') {
  const { headers, rows } = parseCsv(text, delimiter)
  return {
    rows: rows.length,
    columns: headers.map((name, i) => {
      const values = rows
        .map((r) => numericCell(r[i]!))
        .filter((v): v is number => v !== null)
      return {
        name,
        nonempty: rows.filter((r) => r[i]!.trim() !== '').length,
        numericValues: values.length,
        mixedUnits: mixedUnits(rows.map((r) => r[i]!)),
        ...(values.length &&
        !personalColumn(name) &&
        !mixedUnits(rows.map((r) => r[i]!))
          ? {
              sum: finiteTotal(values.reduce((a, b) => a + b, 0)),
              mean:
                finiteTotal(values.reduce((a, b) => a + b, 0)) / values.length,
              min: values.reduce((a, b) => Math.min(a, b)),
              max: values.reduce((a, b) => Math.max(a, b))
            }
          : {})
      }
    }),
    note: 'Statistics use every parsed row. Numeric strings retain their source units; percentages are percentage points. File data is separate from live Klaviyo data.'
  }
}
export function prepareAttachment(name: string, bytes: Uint8Array) {
  if (!bytes.length || bytes.length > attachmentMaxBytes)
    throw new Error('Use files up to 3 MB each.')
  const ext = name.toLowerCase().split('.').at(-1)
  if (['png', 'jpg', 'jpeg', 'webp'].includes(ext ?? '')) {
    if (bytes.length > 2 * 1024 * 1024)
      throw new Error('Use images up to 2 MB each.')
    const image = validateDesignBytes(bytes, name)
    return {
      mediaType: image.mediaType,
      extension: image.extension,
      text: null,
      pages: null
    }
  }
  if (ext === 'pdf') {
    const text = Buffer.from(bytes).toString('latin1')
    if (!text.startsWith('%PDF-') || /\/Encrypt\b/.test(text))
      throw new Error('Use an unencrypted PDF.')
    const counts = [...text.matchAll(/\/Count\s+(\d+)/g)].map((m) =>
      Number(m[1])
    )
    const pages = counts.length ? counts.reduce((a, b) => Math.max(a, b), 0) : 0
    if (!pages || pages > 20)
      throw new Error(
        'Use a PDF of up to 20 pages with a readable page count. Export it again if needed.'
      )
    return { mediaType: 'application/pdf', extension: 'pdf', text: null, pages }
  }
  if (!['csv', 'tsv', 'txt', 'md', 'json', 'html'].includes(ext ?? ''))
    throw new Error(
      'Use PNG, JPG, WebP, PDF, CSV, TSV, TXT, Markdown, JSON or HTML.'
    )
  if (bytes.length > 1024 * 1024)
    throw new Error('Use text and CSV files up to 1 MB each.')
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true })
      .decode(bytes)
      .replace(/^\uFEFF/, '')
  } catch {
    throw new Error('Save this file as UTF-8 text and try again.')
  }
  if (text.includes('\u0000')) throw new Error('This file is not plain text.')
  if (ext === 'csv' || ext === 'tsv')
    csvSummary(text, ext === 'tsv' ? '\t' : ',')
  if (ext === 'json')
    try {
      JSON.parse(text)
    } catch {
      throw new Error('The JSON file could not be parsed.')
    }
  return {
    mediaType:
      ext === 'csv'
        ? 'text/csv'
        : ext === 'tsv'
          ? 'text/tab-separated-values'
          : 'text/plain',
    extension: ext!,
    text,
    pages: null
  }
}
export const fileQuerySchema = z
  .object({
    where: z
      .array(
        z.object({
          column: z.string().max(200),
          op: z.enum(['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'contains']),
          value: z.union([z.string().max(500), z.number().finite()])
        })
      )
      .max(8)
      .default([]),
    groupBy: z.array(z.string().max(200)).max(2).default([]),
    measures: z
      .array(
        z.object({
          label: z.string().min(1).max(80),
          op: z.enum(['count', 'distinct', 'sum', 'mean', 'min', 'max']),
          column: z.string().max(200).nullable()
        })
      )
      .min(1)
      .max(6),
    limit: z.number().int().min(1).max(30).default(20)
  })
  .strict()
export function queryCsv(text: string, input: unknown, delimiter = ',') {
  const q = fileQuerySchema.parse(input),
    { headers, rows } = parseCsv(text, delimiter)
  const columns = [
    ...q.groupBy,
    ...q.where.map((w) => w.column),
    ...q.measures.flatMap((m) => (m.column ? [m.column] : []))
  ]
  for (const column of columns)
    if (!headers.includes(column))
      throw new Error(`The column ${column} is not in this file.`)
  if (q.groupBy.some(personalColumn))
    throw new Error(
      'Use aggregate measures rather than grouping by personal identifiers.'
    )
  if (
    q.measures.some(
      (m) =>
        m.column &&
        personalColumn(m.column) &&
        !['count', 'distinct'].includes(m.op)
    )
  )
    throw new Error(
      'Personal identifiers support counts and distinct counts only.'
    )
  const filtered = rows.filter((row) =>
    q.where.every((w) => {
      const raw = row[headers.indexOf(w.column)]!,
        number = numericCell(raw)
      if (typeof w.value === 'number' && number === null) return false
      const left = typeof w.value === 'number' ? (number ?? NaN) : raw,
        right = w.value
      switch (w.op) {
        case 'eq':
          return left === right
        case 'ne':
          return left !== right
        case 'contains':
          return String(left)
            .toLowerCase()
            .includes(String(right).toLowerCase())
        case 'gt':
          return left > right
        case 'gte':
          return left >= right
        case 'lt':
          return left < right
        case 'lte':
          return left <= right
      }
    })
  )
  const groups = new Map<string, string[][]>()
  for (const row of filtered) {
    const key = JSON.stringify(q.groupBy.map((c) => row[headers.indexOf(c)]))
    const group = groups.get(key) ?? []
    group.push(row)
    groups.set(key, group)
    if (groups.size > 2000)
      throw new Error(
        'Too many groups. Filter this query or choose a broader grouping.'
      )
  }
  if (!q.groupBy.length && !groups.size) groups.set('[]', [])
  const output = [...groups]
    .map(([key, items]) => ({
      group: JSON.parse(key) as string[],
      values: q.measures.map((m) => {
        if (m.op === 'count') return items.length
        if (!m.column) throw new Error('Choose a column for this measure.')
        const cells = items.map((r) => r[headers.indexOf(m.column!)]!)
        if (m.op === 'distinct')
          return new Set(cells.filter((c) => c.trim() !== '')).size
        if (mixedUnits(cells))
          throw new Error(
            'Mixed currencies or percentage units cannot be combined. Filter this column to one unit first.'
          )
        const numbers = cells
          .map(numericCell)
          .filter((n): n is number => n !== null)
        if (!numbers.length) return null
        if (m.op === 'min') return numbers.reduce((a, b) => Math.min(a, b))
        if (m.op === 'max') return numbers.reduce((a, b) => Math.max(a, b))
        const sum = finiteTotal(numbers.reduce((a, b) => a + b, 0))
        return m.op === 'mean' ? sum / numbers.length : sum
      })
    }))
    .sort((a, b) => Number(b.values[0] ?? 0) - Number(a.values[0] ?? 0))
  return {
    sourceRows: rows.length,
    matchedRows: filtered.length,
    columns: [...q.groupBy, ...q.measures.map((m) => m.label)],
    rows: output.slice(0, q.limit).map((r) => [...r.group, ...r.values]),
    totalGroups: output.length,
    partial: output.length > q.limit,
    note: 'Computed from every matching CSV row. Groups are sorted by the first measure, descending. Blank/non-numeric cells are excluded from numeric measures. Uploaded data is not live Klaviyo data.'
  }
}
