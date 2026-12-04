import 'server-only'
import { ImapFlow, type ImapFlowOptions } from 'imapflow'
import {
  InboundTransportError,
  type InboundCaptureTransport,
  type InboundSession
} from '@/lib/providers/inbound-capture'
import {
  gmailOptions,
  imapError,
  type ImapClient,
  type ImapConfig
} from './imap'
import { readInBatches, transportIdsPerRead } from './in-batches'
import { readInboxMessage } from './mime'
import {
  selectionVersion,
  type ObserverEmail,
  type ObserverSelection
} from './observer-sheet'
import { createServiceClient } from '@/lib/supabase/service'

export type ObserverImap = ImapClient & Pick<ImapFlow, 'list'>
const refuse = () =>
  new InboundTransportError('protocol', 'observer_message_not_approved')
const same = (a: ObserverEmail, b: ObserverEmail) =>
  JSON.stringify(a) === JSON.stringify(b)

/** Which of these Observer emails GROS already holds, by transport id. */
export type ImportedObserverIds = (
  transportIds: string[]
) => Promise<ReadonlySet<string>>

/**
 * The approved emails already recorded (any state), read with the server's
 * own client. Without that client nothing is skipped: original-message
 * deduplication still stops a second record. A failed read fails the poll.
 */
export const importedObserverIds: ImportedObserverIds = async (ids) => {
  const service = createServiceClient()
  if (!service || !ids.length) return new Set()
  const read = await readInBatches(
    ids,
    (batch) =>
      service
        .from('inbox_messages')
        .select('transport_id')
        .in('transport_id', batch),
    transportIdsPerRead
  )
  if (read.error)
    throw new InboundTransportError(
      'unavailable',
      'observer_imported_unavailable'
    )
  return new Set(
    read.data.flatMap((r) => (r.transport_id ? [r.transport_id] : []))
  )
}

/** Sheet-selected originals, including older mail approved after it arrived.
 * The cursor belongs to the selected set, not Gmail's arrival order.
 * Uses existing Gmail credentials, exact message IDs, and read-only folders.
 * An approved email GROS already holds is passed over without asking Gmail,
 * so a changed selection (which restarts the cursor) re-reads nothing: each
 * poll's few seconds go to emails not yet collected.
 */
export function observerGmailTransport(
  config: ImapConfig,
  selection: ObserverSelection,
  connect: (o: ImapFlowOptions) => ObserverImap = (o) => new ImapFlow(o),
  imported: ImportedObserverIds = importedObserverIds
): InboundCaptureTransport {
  const at = config.user.lastIndexOf('@')
  return {
    kind: 'gmail_imap',
    mailbox: 'gmail',
    synthetic: false,
    base: {
      local: config.user.slice(0, at),
      domain: config.user.slice(at + 1)
    },
    async open(): Promise<InboundSession> {
      const rows = (await selection.read()).sort((a, b) =>
          a.id.localeCompare(b.id)
        ),
        version = selectionVersion(rows)
      const held = await imported(rows.map((r) => 'observer:' + r.id)),
        wanted = rows.filter((r) => !held.has('observer:' + r.id)).length
      const selected = new Map<
        number,
        { entry: ObserverEmail; folder: string; uid: number }
      >()
      const client = connect(gmailOptions(config))
      client.on('error', () => {})
      let release: (() => void) | undefined
      try {
        if (wanted) await client.connect()
        // All Mail first: nearly every approved email is there.
        const order = ['\\All', '\\Junk', '\\Trash']
        const folders = wanted
          ? (await client.list())
              .filter((f) => order.includes(f.specialUse ?? ''))
              .sort(
                (a, b) =>
                  order.indexOf(a.specialUse ?? '') -
                  order.indexOf(b.specialUse ?? '')
              )
              .map((f) => f.path)
          : []
        if (wanted && !folders.length) throw refuse()
        // The folder held now: asking for it again keeps the same lock.
        let locked: string | undefined
        const lock = async (folder: string) => {
          if (release && locked === folder) return
          release?.()
          release = undefined
          locked = undefined
          release = (await client.getMailboxLock(folder, { readOnly: true }))
            .release
          locked = folder
        }
        const approved = async (entry: ObserverEmail) => {
          const current = (await selection.read()).find(
            (e) => e.id === entry.id
          )
          if (!current || !same(current, entry)) throw refuse()
        }
        return {
          async list(cursor, limit) {
            const start = cursor.uidValidity === version ? cursor.lastUid : 0,
              messages = []
            let scannedThrough = start
            const until = Date.now() + 6000
            for (
              let i = start;
              i < rows.length && messages.length < limit && Date.now() < until;
              i++
            ) {
              scannedThrough = i + 1
              const entry = rows[i]
              if (held.has('observer:' + entry.id)) continue
              let found: { folder: string; uid: number } | undefined
              const byGmailId = /^[a-f0-9]{1,16}$/.test(entry.gmailId)
              for (const folder of folders) {
                await lock(folder)
                const ids = await client.search(
                  byGmailId
                    ? { emailId: BigInt('0x' + entry.gmailId).toString() }
                    : { gmailraw: 'rfc822msgid:' + entry.messageId },
                  { uid: true }
                )
                if (ids === false || ids.length > 1) throw refuse()
                if (ids.length) {
                  if (found) throw refuse()
                  found = { folder, uid: ids[0] }
                  // A Gmail message ID names one message, kept in exactly
                  // one of All Mail, Spam and Trash: no need to look on.
                  // A Message-ID can repeat, so it is checked everywhere.
                  if (byGmailId) break
                }
              }
              if (!found) continue
              await lock(found.folder)
              const meta = await client.fetchOne(
                String(found.uid),
                { size: true, internalDate: true },
                { uid: true }
              )
              if (!meta || !meta.size) throw refuse()
              selected.set(i + 1, { entry, ...found })
              messages.push({
                uid: i + 1,
                size: meta.size,
                transportId: 'observer:' + entry.id,
                internalDate: new Date(
                  meta.internalDate ?? Date.now()
                ).toISOString()
              })
            }
            return {
              uidValidity: version,
              messages,
              scannedThrough,
              more: scannedThrough < rows.length
            }
          },
          async fetchRaw(uid, maxBytes) {
            const match = selected.get(uid)
            if (!match) throw refuse()
            await approved(match.entry)
            await lock(match.folder)
            const result = await client.fetchOne(
              String(match.uid),
              { source: { maxLength: maxBytes + 1 } },
              { uid: true }
            )
            if (!result || !result.source) throw refuse()
            const raw = new Uint8Array(result.source)
            if (raw.length > maxBytes)
              throw new InboundTransportError('too_large', 'message_too_large')
            const parsed = await readInboxMessage(raw)
            if (
              !parsed ||
              !parsed.recipients
                .map((a) => a.toLowerCase())
                .includes(match.entry.alias) ||
              parsed.fromAddress?.toLowerCase() !== match.entry.sender ||
              (match.entry.messageId &&
                parsed.messageId !== match.entry.messageId)
            )
              throw new InboundTransportError(
                'protocol',
                'observer_identity_mismatch'
              )
            await approved(match.entry)
            return raw
          },
          captureDomain(uid) {
            return selected.get(uid)?.entry.domain ?? null
          },
          async markProcessed() {
            /* Observer's receiving mailbox is never mutated. */
          },
          async close() {
            release?.()
            await client.logout().catch(() => {})
          }
        }
      } catch (error) {
        release?.()
        await client.logout().catch(() => {})
        throw imapError(error)
      }
    }
  }
}
