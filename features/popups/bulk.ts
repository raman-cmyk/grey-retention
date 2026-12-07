import { inflateRawSync } from 'node:zlib'
import { z } from 'zod'
import { safeArchivePath } from '@/features/assets/archive'
import { crc32 } from '@/lib/binary'
import type { TemplateMeta } from './actions'
import {
  compileTemplate,
  parseSchema,
  suggestSchema,
  type CompiledTemplate,
  type TemplateSchema
} from './compile'
import { hasErrors, type Issue } from './issues'

/**
 * POP-001 "Add many at once": reads a zip of popup templates and compiles
 * each one with the same compiler the single-template editor uses. Pure
 * and server-safe (no React, no database): `bulk-actions.ts` saves what
 * comes out of here.
 *
 * Zip layout: one folder per popup holding `index.html` (or
 * `<folder>.html`), an optional `style.css` (or `<folder>.css`) and an
 * optional `popup.json` with the title, description, category, tags and
 * brand mapping. A flat zip works too: `game.html`, `game.css`,
 * `game.json` belong together by their file stem. Only text files are
 * read; anything else is reported and skipped.
 */

export const bulkLimits = {
  popups: 200,
  /** Zip entries (3 files per popup, with room for stray files). */
  entries: 1000,
  compressed: 10 * 1024 * 1024,
  expanded: 40 * 1024 * 1024,
  /** One HTML, CSS or JSON file. The compiler refuses above 200,000 chars. */
  file: 1024 * 1024
}

const slotName = z.string().trim().min(1).max(40)
const colorMapping = z.object({ literal: z.string().trim(), slot: slotName })
const textMapping = z.object({ className: z.string().trim(), slot: slotName })

/** `popup.json`: everything optional; the folder name fills in the title. */
export const popupJsonSchema = z.object({
  title: z.string().trim().max(80).optional(),
  description: z.string().trim().max(400).optional(),
  category: z.string().trim().max(40).optional(),
  tags: z.array(z.string().trim().min(1).max(30)).max(10).optional(),
  nextClass: z.string().trim().max(60).optional(),
  colors: z.array(colorMapping).max(20).optional(),
  texts: z.array(textMapping).max(30).optional()
})
export type PopupJson = z.infer<typeof popupJsonSchema>

export type PopupEntry = {
  /** The folder (or file stem) the popup came from. */
  name: string
  html: string
  css: string
  meta: PopupJson
}
export type BulkFailure = { name: string; error: string }

export type ReadyPopup = {
  name: string
  meta: TemplateMeta
  html: string
  css: string
  schema: TemplateSchema
  compiled: CompiledTemplate
  issues: Issue[]
}
export type RefusedPopup = { name: string; errors: string[] }

// ------------------------------------------------------------ zip reading

type RawEntry = { name: string; bytes: Uint8Array }

const utf8 = new TextDecoder('utf-8', { fatal: true })

/**
 * A bounded central-directory reader (stored and deflate only; no ZIP64,
 * encryption or links), the same approach as the asset intake. Nothing is
 * written to disk.
 */
function readZipEntries(input: Uint8Array): {
  entries: RawEntry[]
  failures: BulkFailure[]
} {
  const zip = Buffer.from(input.buffer, input.byteOffset, input.byteLength)
  if (zip.length < 22) throw new Error('This is not a zip file.')
  if (zip.length > bulkLimits.compressed)
    throw new Error('The zip is larger than 10 MB.')
  let end = -1
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--)
    if (
      zip.readUInt32LE(i) === 0x06054b50 &&
      i + 22 + zip.readUInt16LE(i + 20) === zip.length
    ) {
      end = i
      break
    }
  if (
    end < 0 ||
    zip.readUInt16LE(end + 4) !== 0 ||
    zip.readUInt16LE(end + 6) !== 0
  )
    throw new Error('This zip cannot be read (split or ZIP64 archive).')
  const count = zip.readUInt16LE(end + 10)
  const start = zip.readUInt32LE(end + 16)
  const size = zip.readUInt32LE(end + 12)
  if (count === 0) throw new Error('The zip is empty.')
  if (count > bulkLimits.entries)
    throw new Error(
      `The zip holds ${count} files; the limit is ${bulkLimits.entries}.`
    )
  if (count !== zip.readUInt16LE(end + 8) || start + size !== end)
    throw new Error('This zip cannot be read (directory mismatch).')
  const entries: RawEntry[] = []
  const failures: BulkFailure[] = []
  const names = new Set<string>()
  let cursor = start
  let expanded = 0
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > end || zip.readUInt32LE(cursor) !== 0x02014b50)
      throw new Error('This zip cannot be read (corrupt directory).')
    const flags = zip.readUInt16LE(cursor + 8)
    const method = zip.readUInt16LE(cursor + 10)
    const crc = zip.readUInt32LE(cursor + 16)
    const packed = zip.readUInt32LE(cursor + 20)
    const length = zip.readUInt32LE(cursor + 24)
    const nameLength = zip.readUInt16LE(cursor + 28)
    const extra = zip.readUInt16LE(cursor + 30)
    const comment = zip.readUInt16LE(cursor + 32)
    const local = zip.readUInt32LE(cursor + 42)
    const mode = zip.readUInt32LE(cursor + 38) >>> 16
    if (cursor + 46 + nameLength + extra + comment > end)
      throw new Error('This zip cannot be read (truncated entry).')
    let name: string
    try {
      name = utf8.decode(zip.subarray(cursor + 46, cursor + 46 + nameLength))
    } catch {
      throw new Error('A file name in the zip is not valid UTF-8.')
    }
    cursor += 46 + nameLength + extra + comment
    if (name.endsWith('/')) continue // a folder
    expanded += length
    if (expanded > bulkLimits.expanded)
      throw new Error('The unpacked zip is larger than 40 MB.')
    try {
      safeArchivePath(name)
      if (names.has(name)) throw new Error('appears twice in the zip')
      names.add(name)
      if (length > bulkLimits.file || packed > bulkLimits.file)
        throw new Error('is larger than 1 MB')
      if (
        (flags & ~0x808) !== 0 ||
        (method !== 0 && method !== 8) ||
        (mode & 0xf000) === 0xa000
      )
        throw new Error('is encrypted, a link or compressed in an unusual way')
      if (
        local + 30 > start ||
        zip.readUInt32LE(local) !== 0x04034b50 ||
        zip.readUInt16LE(local + 8) !== method ||
        zip.readUInt16LE(local + 6) !== flags
      )
        throw new Error('has a damaged header')
      const localNameLength = zip.readUInt16LE(local + 26)
      const localExtra = zip.readUInt16LE(local + 28)
      const dataStart = local + 30 + localNameLength + localExtra
      if (
        dataStart + packed > start ||
        utf8.decode(zip.subarray(local + 30, local + 30 + localNameLength)) !==
          name
      )
        throw new Error('has a damaged header')
      const compressed = zip.subarray(dataStart, dataStart + packed)
      const bytes =
        method === 0
          ? compressed
          : inflateRawSync(compressed, { maxOutputLength: length + 1 })
      if (bytes.length !== length || crc32(bytes) !== crc)
        throw new Error('is damaged (checksum mismatch)')
      entries.push({ name, bytes })
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : 'could not be read'
      failures.push({
        name,
        error:
          reason === 'Unsafe archive path'
            ? `${name} has an unsafe path (.. or an absolute path) and was skipped`
            : `${name} ${reason}`
      })
    }
  }
  if (cursor !== end)
    throw new Error('This zip cannot be read (unexpected data).')
  return { entries, failures }
}

// --------------------------------------------------------------- grouping

const textKinds = {
  html: 'html',
  htm: 'html',
  css: 'css',
  json: 'json'
} as const
type TextKind = (typeof textKinds)[keyof typeof textKinds]

const ignored = (path: string) =>
  path.split('/').some((p) => p.startsWith('.') || p === '__MACOSX')

const extensionOf = (file: string) =>
  file.includes('.') ? file.slice(file.lastIndexOf('.') + 1).toLowerCase() : ''
const stemOf = (file: string) =>
  file.includes('.') ? file.slice(0, file.lastIndexOf('.')) : file

/** `game-one_v2` → `Game one v2`. */
export function readableName(name: string) {
  const words = name
    .replace(/[-_.]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim()
  return words ? words[0]!.toUpperCase() + words.slice(1) : ''
}

/** A category from the folder name when `popup.json` gives none. */
export function categoryFor(name: string) {
  const n = name.toLowerCase()
  if (/game|spin|wheel|scratch|card|lottery|lucky/.test(n)) return 'Game'
  if (/exit/.test(n)) return 'Exit intent'
  if (/newsletter|subscribe|news/.test(n)) return 'Newsletter'
  return 'Signup'
}

/**
 * Drops a wrapper folder the zip tool added (`popups/<each popup>/…`) so
 * the popups' own folders become the top level. The last folder level is
 * kept when it looks like one popup (one HTML file), and dropped when it
 * holds several flat popups (`all/game.html`, `all/news.html`).
 */
function stripWrapper(paths: string[]) {
  let out = paths
  for (;;) {
    const first = out[0]?.split('/')[0]
    if (!first || !out.every((p) => p.startsWith(`${first}/`))) return out
    const deeper = out.some((p) => p.split('/').length > 2)
    const htmlFiles = out.filter((p) => /\.html?$/i.test(p)).length
    if (!deeper && htmlFiles <= 1) return out
    out = out.map((p) => p.slice(first.length + 1))
  }
}

type Group = { files: Map<string, { kind: TextKind; path: string }> }

function pickFile(
  group: Group,
  name: string,
  kind: TextKind,
  canonical: string[]
): { path: string } | { error: string } | null {
  const candidates = [...group.files.entries()].filter(
    ([, f]) => f.kind === kind
  )
  if (candidates.length === 0) return null
  for (const c of canonical) {
    const hit = candidates.find(([file]) => file.toLowerCase() === c)
    if (hit) return { path: hit[1].path }
  }
  if (candidates.length === 1) return { path: candidates[0]![1].path }
  return {
    error: `${name} has ${candidates.length} ${kind.toUpperCase()} files. Name the one to use ${canonical[0]}.`
  }
}

/** Reads a zip into popups (HTML, CSS and `popup.json`) grouped by folder. */
export function unpackPopupZip(bytes: Uint8Array): {
  popups: PopupEntry[]
  failures: BulkFailure[]
} {
  const { entries, failures } = readZipEntries(bytes)
  const kept = entries.filter((e) => !ignored(e.name))
  const relative = stripWrapper(kept.map((e) => e.name))
  const byPath = new Map(kept.map((e, i) => [relative[i]!, e]))

  const groups = new Map<string, Group>()
  for (const [path, entry] of byPath) {
    const parts = path.split('/')
    const file = parts[parts.length - 1]!
    const kind = textKinds[extensionOf(file) as keyof typeof textKinds]
    if (!kind) {
      failures.push({
        name: entry.name,
        error: `${entry.name} is not an HTML, CSS or JSON file and was skipped`
      })
      continue
    }
    if (parts.length > 2) {
      failures.push({
        name: entry.name,
        error: `${entry.name} is inside a nested folder. Put each popup's files directly in its own folder.`
      })
      continue
    }
    const name = parts.length === 2 ? parts[0]! : stemOf(file)
    const group = groups.get(name) ?? { files: new Map() }
    group.files.set(file, { kind, path })
    groups.set(name, group)
  }
  if (groups.size > bulkLimits.popups)
    throw new Error(
      `The zip holds ${groups.size} popups; the limit is ${bulkLimits.popups} per upload.`
    )

  const popups: PopupEntry[] = []
  const text = (path: string, what: string) => {
    const raw = byPath.get(path)!.bytes
    try {
      return utf8.decode(raw).replace(/^﻿/, '')
    } catch {
      throw new Error(`${what} is not a text file (UTF-8).`)
    }
  }
  for (const [name, group] of groups) {
    try {
      const html = pickFile(group, name, 'html', [
        'index.html',
        'index.htm',
        `${name.toLowerCase()}.html`
      ])
      if (!html)
        throw new Error(`${name} has no HTML file (index.html or ${name}.html)`)
      if ('error' in html) throw new Error(html.error)
      const css = pickFile(group, name, 'css', [
        'style.css',
        'styles.css',
        `${name.toLowerCase()}.css`
      ])
      if (css && 'error' in css) throw new Error(css.error)
      const json = pickFile(group, name, 'json', [
        'popup.json',
        `${name.toLowerCase()}.json`
      ])
      if (json && 'error' in json) throw new Error(json.error)
      let meta: PopupJson = {}
      if (json) {
        let parsed: unknown
        try {
          parsed = JSON.parse(text(json.path, `${name}'s popup.json`))
        } catch {
          throw new Error(`${name}'s popup.json is not valid JSON`)
        }
        const checked = popupJsonSchema.safeParse(parsed)
        if (!checked.success) {
          const first = checked.error.issues[0]
          throw new Error(
            `${name}'s popup.json: ${first?.path.join('.') || 'the file'} ${first?.message.toLowerCase() ?? 'is not right'}`
          )
        }
        meta = checked.data
      }
      popups.push({
        name,
        html: text(html.path, `${name}'s HTML`),
        css: css ? text(css.path, `${name}'s CSS`) : '',
        meta
      })
    } catch (error) {
      failures.push({
        name,
        error: error instanceof Error ? error.message : `${name} was skipped`
      })
    }
  }
  return { popups, failures }
}

// -------------------------------------------------------------- compiling

/** The brand mapping: GROS's suggestion, with `popup.json`'s choices on top. */
export function mappingFor(
  suggested: TemplateSchema,
  meta: PopupJson
): TemplateSchema {
  // Plain strings here; `parseSchema` keeps only real slots and classes.
  const colors: { literal: string; slot: string }[] = [...suggested.colors]
  for (const c of meta.colors ?? []) {
    const i = colors.findIndex(
      (x) => x.literal.toLowerCase() === c.literal.toLowerCase()
    )
    const entry = { literal: c.literal, slot: c.slot }
    if (i >= 0) colors[i] = entry
    else colors.push(entry)
  }
  const texts: { className: string; slot: string }[] = [...suggested.texts]
  for (const t of meta.texts ?? []) {
    const className = t.className.replace(/^\./, '')
    const i = texts.findIndex((x) => x.className === className)
    const entry = { className, slot: t.slot }
    if (i >= 0) texts[i] = entry
    else texts.push(entry)
  }
  return parseSchema({
    colors,
    texts,
    nextClass: meta.nextClass ?? suggested.nextClass
  })
}

/** The details the library stores, from `popup.json` and the folder name. */
export function templateMetaFor(entry: PopupEntry): TemplateMeta {
  const fallback = readableName(entry.name)
  const title = (entry.meta.title || fallback).slice(0, 80)
  return {
    title: title.length >= 2 ? title : `Popup ${fallback || entry.name}`,
    description: entry.meta.description ?? '',
    category: entry.meta.category || categoryFor(entry.name),
    tags: (entry.meta.tags ?? []).filter(Boolean).slice(0, 10),
    coverUrl: ''
  }
}

/**
 * Compiles every popup the way "Check and preview" does: a first pass to
 * suggest the brand mapping, `popup.json` applied over it, then the real
 * pass. Popups with errors are refused with the compiler's own words.
 */
export function compilePopupEntries(entries: readonly PopupEntry[]): {
  ready: ReadyPopup[]
  refused: RefusedPopup[]
} {
  const ready: ReadyPopup[] = []
  const refused: RefusedPopup[] = []
  for (const entry of entries) {
    const first = compileTemplate({ html: entry.html, css: entry.css })
    const schema = mappingFor(suggestSchema(first.compiled), entry.meta)
    const { compiled, issues } = compileTemplate({
      html: entry.html,
      css: entry.css,
      schema
    })
    if (hasErrors(issues)) {
      refused.push({
        name: entry.name,
        errors: issues
          .filter((i) => i.severity === 'error')
          .map((i) => i.message)
      })
      continue
    }
    ready.push({
      name: entry.name,
      meta: templateMetaFor(entry),
      html: entry.html,
      css: entry.css,
      schema,
      compiled,
      issues
    })
  }
  return { ready, refused }
}
