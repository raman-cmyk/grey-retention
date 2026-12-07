import 'server-only'
import { constants, inflateSync } from 'node:zlib'

/**
 * What the server can tell about an uploaded PDF from its bytes alone,
 * without a PDF library: whether it is a PDF, whether it is password
 * protected, and how many pages it has (the page tree's `/Count`).
 *
 * The page tree may sit in a compressed object stream (PDF 1.5 and later,
 * as design tools often export); those streams are inflated to find it,
 * within fixed limits so a hostile file cannot use much memory. Only the
 * `/Count` of a `/Type /Pages` node counts (an outline's `/Count` is about
 * bookmarks), and the largest one is the root's: the whole document.
 */

export type PdfFacts =
  | { ok: true; pages: number }
  | { ok: false; reason: 'not_pdf' | 'encrypted' | 'no_page_count' }

/** Inflated bytes read from one object stream (a larger one is skipped), and from all. */
const maxStreamBytes = 4 * 1024 * 1024
const maxTotalBytes = 24 * 1024 * 1024
/** Object streams opened at most. */
const maxStreams = 400
/** How far a dictionary is searched for its own bounds. */
const maxDictSpan = 16 * 1024
/**
 * Dictionaries looked at in one file at most. A real file has one page
 * tree node per few pages; a hostile one cannot make the search long.
 */
const maxDicts = 1500

export function readPdf(bytes: Uint8Array): PdfFacts {
  const text = Buffer.from(
    bytes.buffer,
    bytes.byteOffset,
    bytes.byteLength
  ).toString('latin1')
  if (!text.startsWith('%PDF-')) return { ok: false, reason: 'not_pdf' }
  if (/\/Encrypt\b/.test(text)) return { ok: false, reason: 'encrypted' }
  // Both places are read and the largest count wins, so a small decoy
  // node cannot hide a longer document.
  const budget = { left: maxDicts }
  const counts = [
    ...pageCounts(text, budget),
    ...objectStreamCounts(text, bytes, budget)
  ]
  if (budget.left < 0) return { ok: false, reason: 'no_page_count' }
  const pages = counts.reduce((a, b) => Math.max(a, b), 0)
  return pages > 0
    ? { ok: true, pages }
    : { ok: false, reason: 'no_page_count' }
}

/** The start of the dictionary around `at` (its `<<`), or -1. */
function dictStart(text: string, at: number) {
  let depth = 0
  for (let i = at - 1; i > 0 && at - i < maxDictSpan; i--) {
    if (text[i] === '>' && text[i - 1] === '>') {
      depth++
      i--
    } else if (text[i] === '<' && text[i - 1] === '<') {
      if (depth === 0) return i - 1
      depth--
      i--
    }
  }
  return -1
}

/** The end of the dictionary that starts at `start` (after its `>>`), or -1. */
function dictEnd(text: string, start: number) {
  let depth = 0
  for (let i = start; i < text.length - 1 && i - start < maxDictSpan; i++) {
    if (text[i] === '<' && text[i + 1] === '<') {
      depth++
      i++
    } else if (text[i] === '>' && text[i + 1] === '>') {
      depth--
      i++
      if (depth === 0) return i + 1
    }
  }
  return -1
}

type Budget = { left: number }

/** The dictionaries around each match of `type`, while the budget lasts. */
function* dicts(text: string, type: RegExp, budget: Budget) {
  for (const m of text.matchAll(type)) {
    if (--budget.left < 0) return
    const start = dictStart(text, m.index)
    const end = start < 0 ? -1 : dictEnd(text, start)
    if (end > m.index) yield { start, end, body: text.slice(start, end) }
  }
}

/** The `/Count` of every page tree node in `text`. */
function pageCounts(text: string, budget: Budget) {
  const counts: number[] = []
  for (const d of dicts(text, /\/Type\s*\/Pages(?![\w#])/g, budget)) {
    const count = /\/Count\s+(\d{1,7})(?!\d)/.exec(d.body)
    if (count) counts.push(Number(count[1]))
  }
  return counts
}

/** Page tree counts inside compressed object streams. */
function objectStreamCounts(text: string, bytes: Uint8Array, budget: Budget) {
  const counts: number[] = []
  let streams = 0,
    total = 0
  for (const d of dicts(text, /\/Type\s*\/ObjStm(?![\w#])/g, budget)) {
    if (++streams > maxStreams || total >= maxTotalBytes) break
    const head = /^\s*stream\r?\n/.exec(text.slice(d.end, d.end + 32))
    if (!head) continue
    const from = d.end + head[0].length
    const to = text.indexOf('endstream', from)
    if (to < 0) continue
    const filter = /\/Filter\s*\[?\s*(\/\w+)?/.exec(d.body)?.[1]
    if (filter && filter !== '/FlateDecode') continue
    if (/\/Filter\s*\[\s*\/\w+\s+\//.test(d.body)) continue
    let inner: Buffer
    try {
      inner = filter
        ? inflateSync(bytes.subarray(from, to), {
            maxOutputLength: Math.min(maxStreamBytes, maxTotalBytes - total),
            finishFlush: constants.Z_SYNC_FLUSH
          })
        : Buffer.from(bytes.subarray(from, to))
    } catch {
      continue
    }
    total += inner.length
    counts.push(...pageCounts(inner.toString('latin1'), budget))
  }
  return counts
}
