import 'server-only'
import { z } from 'zod'
import {
  catalogAdminEndpoint,
  catalogBucket,
  catalogJob
} from '@/features/admin-email-catalog/contracts'
import {
  entryRow,
  type CatalogDb,
  type CatalogRow
} from '@/features/admin-email-catalog/data'
import { catalogPicture } from '@/features/admin-email-catalog/references'
import { catalogTitle } from '@/features/admin-email-catalog/title'
import { untyped } from '@/features/popups/data'
import { packLimit, type DesignPack, type PackEmail } from './model'

/**
 * PACK-001: design packs, made in the GROS admin from emails in the email
 * library and shown to every store owner. All reads and writes here use the
 * service client, after the caller checked who is asking: owners see only
 * published packs and the pack their store chose.
 */
const pictureLifetime = 3600
/** Where an owner's page reads the HTML of a pack's email. */
export const packHtmlHref = (id: string) => `/api/v1/design-packs?email=${id}`

const packRow = z.object({
  id: z.uuid(),
  name: z.string(),
  note: z.string(),
  published: z.boolean(),
  design_pack_emails: z.array(
    z.object({
      position: z.number(),
      removed_at: z.string().nullable(),
      admin_email_catalog: entryRow
    })
  )
})
type PackRow = z.infer<typeof packRow>

const select = `id,name,note,published,design_pack_emails(position,removed_at,admin_email_catalog(id,source_key,title,kind,labels,source_path,preview_path,source_data,created_by,created_at,deleted_at))`

const rowsOf = (pack: PackRow): CatalogRow[] =>
  pack.design_pack_emails
    .filter((e) => !e.removed_at && !e.admin_email_catalog.deleted_at)
    .sort((a, b) => a.position - b.position)
    .map((e) => e.admin_email_catalog)

async function readRows(
  service: CatalogDb,
  which: { id: string } | { published: true } | null
): Promise<PackRow[]> {
  let query = untyped(service).from('design_packs').select(select)
  if (which && 'id' in which) query = query.eq('id', which.id)
  else if (which) query = query.eq('published', true)
  const read = await query.order('created_at').order('id')
  if (read.error) throw new Error('design_packs_unavailable')
  return z.array(packRow).parse(read.data)
}

/** What owners can use of a pack: labelled emails with a whole design. */
const usable = (row: CatalogRow) =>
  !!row.labels && !row.labels.isCopyBrief && !!catalogPicture(row)

/** The packs as owners see them, each picture signed once. */
async function shown(service: CatalogDb, packs: PackRow[]) {
  const all = packs.map((pack) => ({ pack, rows: rowsOf(pack).filter(usable) }))
  const paths = [
    ...new Set(
      all.flatMap(({ rows }) =>
        rows.flatMap((row) => {
          const picture = catalogPicture(row)
          return picture && picture !== 'html' ? [picture.path] : []
        })
      )
    )
  ]
  const signed = paths.length
    ? await service.storage
        .from(catalogBucket)
        .createSignedUrls(paths, pictureLifetime)
    : { data: [], error: null }
  const urls = new Map(signed.data?.map((s) => [s.path, s.signedUrl]))
  const email = (row: CatalogRow): PackEmail => {
    const picture = catalogPicture(row)
    const labels = row.labels!
    return {
      id: row.id,
      title: catalogTitle(row),
      thumb:
        picture && picture !== 'html' ? (urls.get(picture.path) ?? null) : null,
      htmlPreview: picture === 'html' ? packHtmlHref(row.id) : null,
      emailType: labels.emailType,
      role: labels.sequenceRole,
      quality: labels.designQuality,
      forCampaign: labels.industry !== 'other'
    }
  }
  return all.map(({ pack, rows }): DesignPack => ({
    id: pack.id,
    name: pack.name,
    note: pack.note,
    published: pack.published,
    emails: rows.map(email)
  }))
}

/** Every pack an owner can choose; one without a usable email is left out. */
export async function publishedPacks(service: CatalogDb) {
  const packs = await shown(
    service,
    await readRows(service, { published: true })
  )
  return packs.filter((pack) => pack.emails.length)
}

/** One pack by id, hidden ones too: a store keeps the pack it chose. */
export async function designPack(service: CatalogDb, id: string) {
  const [pack] = await shown(service, await readRows(service, { id }))
  return pack ?? null
}

export type AdminPackEmail = {
  id: string
  title: string
  thumb: string | null
  htmlPreview: string | null
  /** Why owners do not see it (yet); null when they do. */
  problem: string | null
  /** GROS is still reading it. */
  waiting: boolean
}
export type AdminPack = Omit<DesignPack, 'emails'> & {
  emails: AdminPackEmail[]
  /** How many of them owners see. */
  ready: number
}

const adminPicture = (row: CatalogRow) => {
  const source = `${catalogAdminEndpoint}&id=${row.id}`
  const picture = catalogPicture(row)
  return {
    id: row.id,
    title: catalogTitle(row),
    thumb: row.preview_path ? `${source}&preview=1` : null,
    htmlPreview: picture === 'html' ? `${source}&view=html` : null
  }
}
export type LibraryFind = ReturnType<typeof adminPicture>

/** Library emails that can go in a pack, as the admin's search shows them. */
export const forPack = (rows: CatalogRow[], inPack: Set<string>) =>
  rows.filter((row) => !inPack.has(row.id) && usable(row)).map(adminPicture)

export async function adminPacks(
  service: CatalogDb,
  id?: string
): Promise<AdminPack[]> {
  const packs = await readRows(service, id ? { id } : null)
  const unread = packs.flatMap((p) =>
    rowsOf(p).flatMap((row) => (row.labels ? [] : [row.id]))
  )
  const jobs = unread.length
    ? await service
        .from('platform_jobs')
        .select('subject_key,status')
        .eq('kind', catalogJob)
        .in('subject_key', unread)
    : { data: [], error: null }
  // A finished job without labels: the email could not be read.
  const stopped = new Set(
    (jobs.data ?? [])
      .filter((job) => ['failed', 'succeeded'].includes(job.status))
      .map((job) => job.subject_key)
  )
  return packs.map((pack) => {
    const emails = rowsOf(pack).map((row): AdminPackEmail => {
      const waiting = !row.labels && !stopped.has(row.id)
      const problem = usable(row)
        ? null
        : waiting
          ? 'GROS is reading this email'
          : !row.labels
            ? 'Could not be read. Retry it in the Email library'
            : row.labels.isCopyBrief
              ? 'Looks like a draft, not a finished design'
              : 'No whole design to show. Upload a picture of it'
      return { ...adminPicture(row), problem, waiting }
    })
    return {
      id: pack.id,
      name: pack.name,
      note: pack.note,
      published: pack.published,
      emails,
      ready: emails.filter((e) => !e.problem).length
    }
  })
}

export type PackCommand =
  | 'save_design_pack'
  | 'add_design_pack_email'
  | 'remove_design_pack_email'
  | 'move_design_pack_email'
  | 'publish_design_pack'

export const packCommand = (
  service: CatalogDb,
  name: PackCommand,
  args: Record<string, unknown>
) => untyped(service).rpc(name, args)

/** Why a change to a pack was refused, in plain words. */
export const packRefused = (error: { code?: string }) =>
  error.code === '23514'
    ? `A pack holds at most ${packLimit} emails.`
    : error.code === '23505'
      ? 'Another pack has this name.'
      : error.code === 'PT409'
        ? 'This pack or email is no longer there. Reload the page.'
        : 'The pack could not be changed. Try again.'

/** A file uploaded on a pack's own page goes in that pack at once. */
export async function addUploadToPack(
  service: CatalogDb,
  pack: string,
  sourceKey: string
): Promise<{ error?: string }> {
  const row = await untyped(service)
    .from('admin_email_catalog')
    .select('id,deleted_at')
    .eq('source_key', sourceKey)
    .maybeSingle()
  if (row.error || !row.data)
    return { error: 'The email was saved but not added. Try again.' }
  if (row.data.deleted_at)
    return { error: 'This email was deleted from the Email library.' }
  const added = await packCommand(service, 'add_design_pack_email', {
    pack,
    email: row.data.id
  })
  return added.error ? { error: packRefused(added.error) } : {}
}
