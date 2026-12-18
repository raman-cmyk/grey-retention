import 'server-only'
import { campaignCopy, type DesignSubmission } from './contracts'
import { verifyCampaignCopy } from './copy'
import type { ClientDesignDb } from './store'
import { visualDigest } from './visual'

const receiptPattern = /^claude-copy-([a-f0-9]{64})\.json$/
export const copyFile = (id: string) => `claude-copy-${id}.json`

export async function readCopyReceipt(
  storage: ReturnType<ClientDesignDb['storage']['from']>,
  folder: string,
  candidate: Pick<
    DesignSubmission,
    'subject' | 'preview_text' | 'html' | 'copy_review_id'
  >
) {
  async function read(id: string) {
    const receipt = await storage.download(`${folder}/${copyFile(id)}`)
    if (receipt.error || !receipt.data) return null
    const raw = await receipt.data.text()
    if (visualDigest(raw) !== id) return null
    try {
      const parsed = campaignCopy.safeParse(JSON.parse(raw))
      return parsed.success ? { id, copy: parsed.data } : null
    } catch {
      return null
    }
  }

  if (candidate.copy_review_id) return read(candidate.copy_review_id)

  // A client that drops the tool receipt can still prove it used the reviewed
  // subject, preview and marked blocks. Only this campaign's receipts qualify.
  const listing = await storage.list(folder, {
    search: 'claude-copy-',
    limit: 16,
    sortBy: { column: 'updated_at', order: 'desc' }
  })
  if (listing.error) return null
  const ids = (listing.data ?? []).flatMap(({ name }) => {
    const match = receiptPattern.exec(name)?.[1]
    return match ? [match] : []
  })
  for (let offset = 0; offset < ids.length; offset += 4) {
    const candidates = await Promise.all(
      ids.slice(offset, offset + 4).map(read)
    )
    const match = candidates.find(
      (entry) =>
        entry && verifyCampaignCopy(entry.copy, candidate, true).length === 0
    )
    if (match) return match
  }
  return null
}
