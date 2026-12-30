import 'server-only'
import sharp from 'sharp'
import { z } from 'zod'
import { photoKey } from '@/features/onboarding/site/photos'
import type { DesignIssue } from './contracts'
import { clientAssetBucket } from './assets'
import {
  designDb,
  type ClientDesignDb,
  type DesignActor,
  type DesignAsset,
  type DesignJob
} from './store'

/**
 * IMG-REPEAT-001: a background or scene picture rests for the store's next
 * ten emails, campaigns and flows together, and for no longer than 60 days.
 * Product photos are left out: a product has to look like itself.
 */
export const restEmails = 10
export const restDays = 60
/** After two answers with the same picture GROS takes the email as it is. */
const pushes = 2

type Asset = Pick<
  DesignAsset,
  'id' | 'job_id' | 'path' | 'role' | 'source_url' | 'product_id'
>
export type RecentEmail = {
  subject: string
  made: string
  pictures: Asset[]
  scenes: string[]
}

/** One name for a photo, whatever size of it was asked for. */
export const pictureKey = (source: string) =>
  /^https:/.test(source) && URL.canParse(source) ? photoKey(source) : source

export const isScene = (
  asset: Pick<Asset, 'product_id' | 'source_url'>,
  never: readonly string[]
) =>
  !asset.product_id &&
  !asset.source_url.includes('/api/client-design/social-icon/') &&
  !never.some((url) => pictureKey(url) === pictureKey(asset.source_url))

const savedPictures = z.object({
  asset_ids: z.array(z.string()).catch([]),
  subject: z.string().catch(''),
  visual_plan: z
    .array(z.object({ role: z.string(), purpose: z.string() }))
    .catch([])
})

/**
 * The store's last emails, newest first, with the scenes in their latest
 * saved design. `never` holds pictures that may always come back (logos, the
 * founder's portrait).
 */
export async function readRecentEmails(
  db: ClientDesignDb,
  actor: DesignActor,
  job: Pick<DesignJob, 'id'>,
  never: readonly string[]
): Promise<RecentEmail[]> {
  const since = new Date(Date.now() - restDays * 86_400_000).toISOString()
  const jobs = await designDb(db)
    .from('client_design_jobs')
    .select('id,created_at')
    .eq('tenant_id', actor.tenant_id)
    .in('type', ['steal', 'one_message', 'sequence_step'])
    .neq('id', job.id)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    // Jobs nobody built yet, and texts, hold no pictures.
    .limit(60)
  if (jobs.error) throw new Error('The last emails could not be read.')
  const ids = (jobs.data ?? []).map(({ id }) => id)
  if (!ids.length) return []
  const saved = await designDb(db)
    .from('client_design_submissions')
    .select(
      'job_id,version,asset_ids:design->asset_ids,subject:design->>subject,visual_plan:design->editorial_brief->visual_plan'
    )
    .in('job_id', ids)
    .order('version', { ascending: false })
    .limit(1000)
  if (saved.error) throw new Error('The last designs could not be read.')
  const latest = new Map<string, z.infer<typeof savedPictures>>()
  for (const row of (saved.data ?? []) as unknown as ({
    job_id: string
  } & Record<string, unknown>)[]) {
    if (latest.has(row.job_id)) continue
    const design = savedPictures.safeParse(row).data
    if (design) latest.set(row.job_id, design)
  }
  const emails = (jobs.data ?? [])
    .filter(({ id }) => latest.get(id)?.asset_ids.length)
    .slice(0, restEmails)
  if (!emails.length) return []
  const assets = await designDb(db)
    .from('client_design_assets')
    .select('id,job_id,path,role,source_url,product_id')
    .in(
      'job_id',
      emails.map(({ id }) => id)
    )
    .is('product_id', null)
    .limit(1000)
  if (assets.error) throw new Error('The last pictures could not be read.')
  return emails.map(({ id, created_at }) => {
    const design = latest.get(id)!
    return {
      subject: design.subject,
      made: created_at,
      pictures: (assets.data ?? []).filter(
        (asset) =>
          asset.job_id === id &&
          design.asset_ids.includes(asset.id) &&
          isScene(asset, never)
      ),
      scenes: design.visual_plan
        .filter(({ role }) => role !== 'product' && role !== 'footer')
        .map(({ purpose }) => purpose)
    }
  })
}

const side = 16
/**
 * What a picture looks like, as 256 light-to-dark steps: the same picture
 * saved again, resized or darker gives nearly the same steps, a cropped copy
 * does not. Null for icons, dividers and plain textures, which may come back.
 */
export async function pictureLook(bytes: Uint8Array) {
  const { width = 0, height = 0 } = await sharp(bytes).metadata()
  if (width < 300 || height < 200) return null
  const pixels = await sharp(bytes)
    .flatten({ background: '#ffffff' })
    .greyscale()
    .resize({ width: side + 1, height: side, fit: 'fill' })
    .normalise()
    .raw()
    .toBuffer()
  const steps: boolean[] = []
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const at = y * (side + 1) + x
      steps.push(pixels[at]! > pixels[at + 1]! + 2)
    }
  const falls = steps.filter(Boolean).length
  return falls < 48 || falls > 208 ? null : steps
}
export type Look = NonNullable<Awaited<ReturnType<typeof pictureLook>>>
export const sameLook = (a: Look, b: Look) =>
  a.filter((step, at) => step !== b[at]).length <= 40

// A registered picture never changes, so its look is worked out once.
const looks = new Map<string, Look | null>()
async function lookOf(db: ClientDesignDb, asset: Asset) {
  const known = looks.get(asset.path)
  if (known !== undefined) return known
  try {
    const file = await db.storage.from(clientAssetBucket).download(asset.path)
    if (file.error || !file.data) return null
    const look = await pictureLook(
      new Uint8Array(await file.data.arrayBuffer())
    )
    if (looks.size > 500) looks.clear()
    looks.set(asset.path, look)
    return look
  } catch {
    return null
  }
}

type Repeat = { asset: Asset; email: RecentEmail; emailsAgo: number }

/** The scenes of this email that are in one of the last emails too. */
export async function findRepeats(
  db: ClientDesignDb,
  scenes: readonly Asset[],
  recent: readonly RecentEmail[]
): Promise<Repeat[]> {
  const found = await Promise.all(
    scenes.map(async (asset): Promise<Repeat | null> => {
      const key = pictureKey(asset.source_url)
      const at = recent.findIndex(({ pictures }) =>
        pictures.some((old) => pictureKey(old.source_url) === key)
      )
      if (at >= 0) return { asset, email: recent[at]!, emailsAgo: at + 1 }
      const look = await lookOf(db, asset)
      if (!look) return null
      const same = await Promise.all(
        recent.map(async ({ pictures }) => {
          const old = await Promise.all(pictures.map((p) => lookOf(db, p)))
          return old.some((other) => other && sameLook(look, other))
        })
      )
      const seen = same.indexOf(true)
      return seen < 0
        ? null
        : { asset, email: recent[seen]!, emailsAgo: seen + 1 }
    })
  )
  return found.flatMap((repeat) => repeat ?? [])
}

/** How many emails ago a photo was last used; null when it is rested. */
export function lastUse(source: string, recent: readonly RecentEmail[]) {
  const key = pictureKey(source)
  const at = recent.findIndex(({ pictures }) =>
    pictures.some((old) => pictureKey(old.source_url) === key)
  )
  return at < 0 ? null : at + 1
}

export type SpareScene = {
  photo_id: string
  label: string | null
  source: string
}

/**
 * What Claude has to change. A store with nothing rested, and no way to make
 * a new scene, may use an old one again, but not the one of its last email
 * while it has another.
 */
export function repeatIssues(
  repeats: readonly Repeat[],
  spare: readonly SpareScene[],
  recent: readonly RecentEmail[],
  canMakeNew: boolean
): DesignIssue[] {
  const rested = spare.filter(({ source }) => lastUse(source, recent) === null)
  const older = spare.filter(
    ({ source }) => (lastUse(source, recent) ?? restEmails + 1) > 1
  )
  const free = rested.length > 0 || canMakeNew
  const choices = (free ? rested : older).slice(0, 6)
  return repeats
    .filter(({ emailsAgo }) => free || (emailsAgo === 1 && older.length > 0))
    .map(({ asset, email, emailsAgo }) => ({
      check: 'repeated_picture',
      message: `This background or scene picture was already in ${emailsAgo === 1 ? 'the store’s last email' : `an email ${emailsAgo} emails ago`} (“${email.subject}”). Use another picture that also fits this email.`,
      found: asset.id,
      allowed: [
        ...(choices.length
          ? [
              `One of these photos from list_brand_photos: ${choices
                .map(
                  ({ photo_id, label }) =>
                    `${photo_id}${label ? ` (${label.slice(0, 80)})` : ''}`
                )
                .join(', ')}.`
            ]
          : []),
        ...(canMakeNew
          ? [
              'A new scene from generate_background, with another place, subject and light than the last emails.'
            ]
          : [])
      ].join(' Or: ')
    }))
}

/** His own words ask for a picture: then it is his choice, repeated or not. */
export const asksForPicture = (words: string | null | undefined) =>
  /\b(?:use|with|show|keep|add|put)\b[^.\n]{0,60}\b(?:photo|picture|image|background)s?\b/i.test(
    words ?? ''
  )

export const stillAsks = (job: Pick<DesignJob, 'try_count'>) =>
  job.try_count < pushes

/** The pictures of a version of this email that already passed. */
export async function acceptedPictures(
  db: ClientDesignDb,
  job: Pick<DesignJob, 'id'>
) {
  const saved = await designDb(db)
    .from('client_design_submissions')
    .select('version,asset_ids:design->asset_ids,passed:qa->passed')
    .eq('job_id', job.id)
    .order('version', { ascending: false })
    .limit(99)
  if (saved.error) throw new Error('Earlier versions could not be read.')
  return new Set(
    ((saved.data ?? []) as unknown as Record<string, unknown>[]).flatMap(
      (row) => (row.passed === true ? savedPictures.parse(row).asset_ids : [])
    )
  )
}

/** For get_job: what the last emails showed, so that the plan starts fresh. */
export const recentScenesBrief = (recent: readonly RecentEmail[]) => ({
  rule: `A background or scene picture rests for ${restEmails} emails. Choose another photo, or make a scene with a different place, subject and light, unless the owner asked for that picture. Product photos may come back.`,
  last_emails: recent.map(({ subject, scenes }, at) => ({
    emails_ago: at + 1,
    subject,
    scenes: scenes.slice(0, 3)
  }))
})
