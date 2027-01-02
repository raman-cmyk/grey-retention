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
import { messageKey } from './addresses'
import { manualBrandForSender } from './manual-subscriptions'
import {
  discoverySubscriptions,
  isCollectorRecipient
} from './discovery-subscriptions'
import {
  selectionVersion,
  type ObserverEmail,
  type ObserverSelection
} from './observer-sheet'

export type ObserverImap = ImapClient & Pick<ImapFlow, 'list'>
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
  connect: (o: ImapFlowOptions) => ObserverImap = (o) => new ImapFlow(o),
  /** INB-MANUAL: a second collector inbox. Rows whose alias is exactly its
   * address are read from it; every other row from the main inbox. */
  manual?: ImapConfig,
  extra?: ImapConfig
): InboundCaptureTransport {
  const at = config.user.lastIndexOf('@')
  type Collector = 'main' | 'manual' | 'extra'
  const credentials = { main: config, manual, extra }
  const extraUser = extra?.user.toLowerCase()
  const manualUser = manual?.user.toLowerCase()
  return {
    kind: 'gmail_imap',
    mailbox: 'gmail',
    synthetic: false,
    base: {
      local: config.user.slice(0, at),
      domain: config.user.slice(at + 1)
    },
    async open(): Promise<InboundSession> {
      const catalog = await selection.readCatalog?.()
      const subscriptions = discoverySubscriptions(catalog)
      const rows = (catalog?.emails ?? (await selection.read())).sort((a, b) =>
          a.id.localeCompare(b.id)
        ),
        version = selectionVersion(rows)
      type Box = {
        client: ObserverImap
        folders: string[]
        release?: () => void
        ready?: Promise<void>
      }
      const boxes = new Map<Collector, Box>()
      const which = (entry: ObserverEmail) =>
        extra && entry.alias === extraUser
          ? 'extra'
          : manual && entry.alias === manualUser
            ? 'manual'
            : 'main'
      const selected = new Map<
        number,
        { entry: ObserverEmail; folder: string; uid: number; manual?: boolean }
      >()
      const closeBox = async (name: Collector, b: Box) => {
        b.release?.()
        b.release = undefined
        await b.client.logout().catch(() => {})
        boxes.delete(name)
      }
      // A second mailbox can take longer than the first socket's idle timeout.
      // Keep one live connection and reopen a closed one after approval reads.
      const box = async (name: Collector) => {
        for (const [key, opened] of boxes)
          if (key !== name || opened.client.usable === false)
            await closeBox(key, opened)
        let b = boxes.get(name)
        if (!b) {
          const client = connect(gmailOptions(credentials[name]!))
          client.on('error', () => {})
          b = { client, folders: [] }
          boxes.set(name, b)
          const opened = b
          b.ready = (async () => {
            await client.connect()
            opened.folders = (await client.list())
              .filter((f) =>
                ['\\All', '\\Junk', '\\Trash'].includes(f.specialUse ?? '')
              )
              .map((f) => f.path)
            if (!opened.folders.length) throw refuse()
          })().catch((error) => {
            throw imapError(error)
          })
        }
        await b.ready
        return b
      }
      const lock = async (b: Box, folder: string) => {
        b.release?.()
        b.release = undefined
        try {
          b.release = (
            await b.client.getMailboxLock(folder, { readOnly: true })
          ).release
        } catch (error) {
          throw imapError(error)
        }
      }
      const closeAll = async () => {
        for (const [name, b] of boxes) await closeBox(name, b)
      }
      const approved = async (entry: ObserverEmail) => {
        if (
          /^(manual|history|extra)-/.test(entry.id) &&
          selection.readCatalog
        ) {
          // The Sheet remains the gate, including a downgrade during a poll.
          const current = await selection.readCatalog()
          if (
            (entry.alias === extraUser ||
              entry.alias === manualUser ||
              entry.alias === config.user.toLowerCase() ||
              (entry.alias.startsWith(
                config.user.slice(0, at).toLowerCase() + '+greyobserver-'
              ) &&
                entry.alias.endsWith(
                  '@' + config.user.slice(at + 1).toLowerCase()
                ))) &&
            manualBrandForSender(discoverySubscriptions(current), entry.sender)
              ?.domain === entry.domain
          )
            return
          throw refuse()
        }
        const current = (await selection.read()).find((e) => e.id === entry.id)
        if (!current || !same(current, entry)) throw refuse()
      }
      try {
        // A legacy per-message selection still validates its first connection
        // at open; catalog discovery connects only when a mailbox is used.
        if (!subscriptions.length && rows.some((r) => which(r) === 'main'))
          await box('main')
        return {
          async list(cursor, limit) {
            const start =
                cursor.uidValidity === version
                  ? Math.min(cursor.lastUid, rows.length)
                  : 0,
              messages = []
            let scannedThrough = start
            const history = {
              complete: true,
              matched: 0,
              known: 0,
              pending: 0,
              byBrand: {} as Record<string, number>
            }
            // Leave most of the worker's eight-second budget for fetching,
            // approval rechecks and storage rather than locating originals.
            const until = Date.now() + 2000
            for (
              let i = start;
              i < rows.length && messages.length < limit && Date.now() < until;
              i++
            ) {
              scannedThrough = i + 1
              const entry = rows[i]
              // Already in the inbox: skip it without a Gmail lookup.
              if (cursor.known?.has('observer:' + entry.id)) continue
              const b = await box(which(entry))
              let found: { folder: string; uid: number } | undefined
              for (const folder of b.folders) {
                await lock(b, folder)
                const ids = await b.client.search(
                  /^[a-f0-9]{1,16}$/.test(entry.gmailId)
                    ? { emailId: BigInt('0x' + entry.gmailId).toString() }
                    : { gmailraw: 'rfc822msgid:' + entry.messageId },
                  { uid: true }
                )
                if (ids === false || ids.length > 1) throw refuse()
                if (ids.length) {
                  if (found) throw refuse()
                  found = { folder, uid: ids[0] }
                }
              }
              if (!found) continue
              await lock(b, found.folder)
              const meta = await b.client.fetchOne(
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
            // Discover new mail directly. No hand-entered message IDs or ratings
            // are needed. Gmail's stable message ID deduplicates folder copies.
            if (
              subscriptions.some((s) => s.domain) &&
              messages.length < limit &&
              scannedThrough >= rows.length
            ) {
              const seen = new Set<string>()
              const deadline = Date.now() + 20_000
              const senderDomains = [
                ...new Set(
                  subscriptions
                    .filter((s) => s.domain)
                    .flatMap((s) => [s.domain, ...s.senders])
                )
              ]
              const collectors: Collector[] = [
                ...(manual ? ['manual' as const] : []),
                'main',
                ...(extra ? ['extra' as const] : [])
              ]
              // Rotate the first mailbox across five-minute polls so a large
              // backfill cannot use every poll's budget ahead of another inbox.
              if (extra)
                collectors.push(
                  ...collectors.splice(
                    0,
                    Math.floor(Date.now() / 60000) % collectors.length
                  )
                )
              for (const name of collectors) {
                if (messages.length >= limit || Date.now() >= deadline) {
                  history.complete = false
                  break
                }
                const b = await box(name)
                const prefix = name === 'main' ? 'history-' : name + '-'
                const user = credentials[name]!.user.toLowerCase()
                const alreadySelected = new Set(
                  rows
                    .filter(
                      (row) =>
                        which(row) === name &&
                        cursor.known?.has('observer:' + row.id)
                    )
                    .map((row) => row.gmailId)
                )
                for (const folder of b.folders) {
                  if (messages.length >= limit || Date.now() >= deadline) {
                    history.complete = false
                    break
                  }
                  await lock(b, folder)
                  const uids = await b.client.search(
                    { or: senderDomains.map((from) => ({ from })) },
                    { uid: true }
                  )
                  if (uids === false) throw refuse()
                  // Metadata only, bounded batches; originals are downloaded later.
                  for (
                    let offset = 0;
                    offset < uids.length &&
                    messages.length < limit &&
                    Date.now() < deadline;
                    offset += 200
                  ) {
                    const batch = []
                    for await (const m of b.client.fetch(
                      uids.slice(offset, offset + 200),
                      {
                        uid: true,
                        envelope: true,
                        size: true,
                        internalDate: true
                      },
                      { uid: true }
                    ))
                      batch.push(m)
                    for (const m of batch.sort((a, b) => a.uid - b.uid)) {
                      if (!m.emailId || !/^\d+$/.test(String(m.emailId)))
                        continue
                      const gmailId = BigInt(m.emailId).toString(16)
                      const id = prefix + gmailId
                      if (seen.has(id)) continue
                      seen.add(id)
                      const sender =
                        m.envelope?.from?.[0]?.address?.toLowerCase() ?? ''
                      const brand = manualBrandForSender(subscriptions, sender)
                      if (!brand) continue
                      history.matched++
                      history.byBrand[brand.domain] =
                        (history.byBrand[brand.domain] ?? 0) + 1
                      if (
                        cursor.known?.has('observer:' + id) ||
                        alreadySelected.has(gmailId) ||
                        (m.envelope?.messageId &&
                          cursor.known?.has(
                            'message:' +
                              messageKey(m.envelope.messageId, new Uint8Array())
                          ))
                      ) {
                        history.known++
                        continue
                      }
                      history.pending++
                      // Preserve the existing manual inbox's UID range. Main
                      // discovery has a separate range so its UIDs cannot
                      // conflict with already stored manual originals.
                      const uid: number =
                        rows.length +
                        1 +
                        (name === 'extra'
                          ? 2 ** 41
                          : name === 'main'
                            ? 2 ** 40
                            : 0) +
                        b.folders.indexOf(folder) * 2 ** 32 +
                        m.uid
                      const entry = {
                        id,
                        domain: brand.domain,
                        alias: user,
                        sender,
                        gmailId,
                        messageId: m.envelope?.messageId ?? ''
                      }
                      selected.set(uid, {
                        entry,
                        folder,
                        uid: m.uid,
                        manual: true
                      })
                      messages.push({
                        uid,
                        size: m.size ?? 0,
                        transportId: 'observer:' + id,
                        internalDate: new Date(
                          m.internalDate ?? Date.now()
                        ).toISOString()
                      })
                      if (messages.length >= limit) {
                        history.complete = false
                        break
                      }
                    }
                    if (Date.now() >= deadline) history.complete = false
                  }
                }
              }
            } else if (subscriptions.length) {
              history.complete = false
            }
            return {
              uidValidity: version,
              messages,
              scannedThrough,
              history,
              more:
                scannedThrough < rows.length ||
                messages.length >= limit ||
                !history.complete
            }
          },
          async fetchRaw(uid, maxBytes) {
            const match = selected.get(uid)
            if (!match) throw refuse()
            await approved(match.entry)
            const b = await box(which(match.entry))
            await lock(b, match.folder)
            const result = await b.client.fetchOne(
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
              !parsed.recipients.some((address) =>
                /^(manual|history|extra)-/.test(match.entry.id) &&
                selection.readCatalog
                  ? isCollectorRecipient(address, match.entry.alias)
                  : address.toLowerCase() === match.entry.alias
              ) ||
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
            /* Observer's receiving mailboxes are never mutated. */
          },
          async close() {
            await closeAll()
          }
        }
      } catch (error) {
        await closeAll()
        throw imapError(error)
      }
    }
  }
}
