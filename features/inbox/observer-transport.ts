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
import { readInboxMessage } from './mime'
import {
  selectionVersion,
  type ObserverEmail,
  type ObserverSelection
} from './observer-sheet'

export type ObserverImap = ImapClient & Pick<ImapFlow, 'list'>
/** How long one listing searches Gmail for selected emails. */
const listMs = 6000
const refuse = () =>
  new InboundTransportError('protocol', 'observer_message_not_approved')
const same = (a: ObserverEmail, b: ObserverEmail) =>
  JSON.stringify(a) === JSON.stringify(b)

/** Sheet-selected originals, including older mail approved after it arrived.
 * The cursor belongs to the selected set, not Gmail's arrival order.
 * Uses existing Gmail credentials, exact message IDs, and read-only folders.
 */
export function observerGmailTransport(
  config: ImapConfig,
  selection: ObserverSelection,
  connect: (o: ImapFlowOptions) => ObserverImap = (o) => new ImapFlow(o)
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
      const selected = new Map<
        number,
        { entry: ObserverEmail; folder: string; uid: number }
      >()
      const client = connect(gmailOptions(config))
      client.on('error', () => {})
      let release: (() => void) | undefined
      try {
        if (rows.length) await client.connect()
        const special = rows.length ? await client.list() : []
        const pathOf = (use: string) =>
          special.find((f) => f.specialUse === use)?.path
        // Gmail keeps every email except spam and trash in All Mail, and
        // Observer's emails skip the inbox, so without All Mail over IMAP
        // nothing can be found: say so instead of finding nothing.
        const allMail = pathOf('\\All')
        if (rows.length && !allMail)
          throw new InboundTransportError(
            'protocol',
            'observer_all_mail_hidden'
          )
        const elsewhere = ['\\Junk', '\\Trash'].flatMap((use) => {
          const path = pathOf(use)
          return path ? [path] : []
        })
        let current: string | undefined
        const lock = async (folder: string) => {
          if (current === folder && release) return
          release?.()
          release = undefined
          current = undefined
          release = (await client.getMailboxLock(folder, { readOnly: true }))
            .release
          current = folder
        }
        const search = async (entry: ObserverEmail) => {
          const ids = await client.search(
            /^[a-f0-9]{1,16}$/.test(entry.gmailId)
              ? { emailId: BigInt('0x' + entry.gmailId).toString() }
              : { gmailraw: 'rfc822msgid:' + entry.messageId },
            { uid: true }
          )
          if (ids === false || ids.length > 1) throw refuse()
          return ids[0]
        }
        const approved = async (entry: ObserverEmail) => {
          const now = (await selection.read()).find((e) => e.id === entry.id)
          if (!now || !same(now, entry)) throw refuse()
        }
        return {
          async list(cursor, limit) {
            const start = cursor.uidValidity === version ? cursor.lastUid : 0
            const found = new Map<number, { folder: string; uid: number }>()
            const began = Date.now()
            // All Mail first, opened once, for as many rows as the listing's
            // time allows, keeping room to search spam and trash (each
            // opened once) for every row All Mail did not have.
            let end = start,
              searches = 0,
              lacking = 0
            if (start < rows.length) await lock(allMail!)
            while (end < rows.length && found.size < limit) {
              const spent = Date.now() - began,
                each = searches ? spent / searches : 0
              if (
                spent + each * (1 + (lacking + 1) * elsewhere.length) >
                listMs
              )
                break
              const uid = await search(rows[end])
              searches++
              if (uid === undefined) lacking++
              else found.set(end, { folder: allMail!, uid })
              end++
            }
            // A row counts as checked only once every folder was searched.
            let checked = end
            for (const folder of elsewhere) {
              const missing: number[] = []
              for (let i = start; i < checked; i++)
                if (!found.has(i)) missing.push(i)
              if (!missing.length) break
              await lock(folder)
              for (const i of missing) {
                if (Date.now() - began >= listMs) {
                  checked = i
                  break
                }
                const uid = await search(rows[i])
                if (uid === undefined) continue
                if (found.has(i)) throw refuse()
                found.set(i, { folder, uid })
              }
            }
            // Sizes and dates, folder by folder (the open one first).
            const hits = [...found].filter(([i]) => i < checked)
            const meta = new Map<number, { size: number; at: Date }>()
            for (const folder of new Set([
              current,
              ...hits.map(([, hit]) => hit.folder)
            ]))
              for (const [i, hit] of hits) {
                if (hit.folder !== folder) continue
                await lock(folder)
                const info = await client.fetchOne(
                  String(hit.uid),
                  { size: true, internalDate: true },
                  { uid: true }
                )
                if (!info || !info.size) throw refuse()
                meta.set(i, {
                  size: info.size,
                  at: new Date(info.internalDate ?? Date.now())
                })
              }
            const messages = hits
              .sort(([a], [b]) => a - b)
              .map(([i, hit]) => {
                selected.set(i + 1, { entry: rows[i], ...hit })
                return {
                  uid: i + 1,
                  size: meta.get(i)!.size,
                  transportId: 'observer:' + rows[i].id,
                  internalDate: meta.get(i)!.at.toISOString()
                }
              })
            return {
              uidValidity: version,
              messages,
              scannedThrough: checked,
              more: checked < rows.length,
              notFound: checked - start - messages.length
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
