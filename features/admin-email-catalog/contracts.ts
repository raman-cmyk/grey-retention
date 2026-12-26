import { z } from 'zod'
import { blockTypes } from '@/features/blocks/catalog'
import { seasonOf } from '@/features/intelligence/classifier'
import { fileKind, fileLimits } from '@/features/email-import/limits'
import {
  angles,
  emailTypes,
  industries,
  offerTypes,
  seasons
} from '@/features/intelligence/taxonomy'

export const catalogJob = 'admin.email_catalog'
export const catalogBucket = 'admin-email-library'
export const catalogPage = '/admin/templates'
export const catalogPageHref = '/admin/templates?view=email-library'
export const catalogAdminEndpoint =
  '/api/v1/admin/library-crawl?feature=email-library'
export const catalogQueueEndpoint =
  '/api/internal/library-crawl?feature=email-library'
/**
 * ADM-EMAIL-CATALOG-010: where an email was collected. Picked at upload;
 * without a pick the database reads the collector's file name, and stores
 * nothing when that does not say.
 */
export const catalogOrigins = [
  'milled',
  'really_good_emails',
  'email_donut',
  'figma',
  'other'
] as const
export const originNames: Record<string, string> = {
  milled: 'Milled',
  really_good_emails: 'Really Good Emails',
  email_donut: 'Email Donut',
  figma: 'Figma',
  other: 'Other',
  unknown: 'Not known'
}
export const catalogFileBytes = fileLimits.rawBytes
export const acceptedCatalogFiles =
  '.eml,.html,.htm,.txt,.png,.jpg,.jpeg,.webp,.pdf'
/**
 * ADM-EMAIL-CATALOG-002: the email profile. Every field answers a question a
 * recommendation asks, for example "a skincare brand teasing a product drop":
 * the niche from broad to specific (skincare → tallow skincare), what the
 * email is for and where it sits in its sequence (teaser, launch, last
 * chance), the offer, the occasion, how it is built (sections, hero,
 * mechanics like a quiz or countdown) and how good a reference it is.
 */
export const profileVersion = 'email-profile-v1'

export const catalogEmailTypes = [
  ...emailTypes,
  'product_drop',
  'engagement',
  'community',
  'survey',
  'loyalty',
  'welcome',
  'abandoned_cart',
  'abandoned_checkout',
  'browse_abandonment',
  'post_purchase',
  'review_request',
  'replenishment',
  'cross_sell',
  'back_in_stock',
  'price_drop',
  'birthday',
  'winback',
  'sunset',
  'order_update',
  'account',
  'service'
] as const

export const sendTypes = [
  'campaign',
  'flow',
  'transactional',
  'unknown'
] as const

/** Where the email sits in its campaign or flow. */
export const sequenceRoles = [
  'single',
  'teaser',
  'launch',
  'reminder',
  'last_chance',
  'extended',
  'first_touch',
  'follow_up',
  'final_touch',
  'unknown'
] as const

export const pricePoints = [
  'budget',
  'mid',
  'premium',
  'luxury',
  'unknown'
] as const

export const urgencies = [
  'none',
  'soft',
  'deadline',
  'countdown',
  'low_stock',
  'limited_edition'
] as const

export const tones = [
  'playful',
  'witty',
  'bold',
  'premium',
  'minimal',
  'warm',
  'emotional',
  'clinical',
  'educational',
  'urgent',
  'nostalgic',
  'edgy',
  'calm',
  'conversational',
  'inspirational'
] as const

export const formats = [
  'designed',
  'plain_text',
  'hybrid',
  'image_only'
] as const

export const heroTypes = [
  'lifestyle_photo',
  'model_photo',
  'product_photo',
  'product_cutout',
  'collage',
  'illustration',
  'text_only',
  'animated',
  'ugc',
  'video_thumbnail',
  'none'
] as const

/** Content devices a designer can reuse, from games to proof. */
export const mechanics = [
  'countdown',
  'quiz',
  'poll',
  'game',
  'checklist',
  'comparison_table',
  'before_after',
  'faq',
  'myth_vs_fact',
  'how_to_steps',
  'gift_finder',
  'bundle_builder',
  'mystery_offer',
  'reviews',
  'ugc_gallery',
  'founder_note',
  'ingredient_breakdown',
  'stats',
  'press_logos',
  'guarantee',
  'shipping_info',
  'product_grid',
  'single_product_feature',
  'collection_tiles',
  'video',
  'loyalty_points',
  'referral',
  'discount_code',
  'story_narrative',
  'meme_humor'
] as const

export const visualStyles = [
  'minimal',
  'editorial',
  'bold_graphic',
  'playful_illustrated',
  'luxury',
  'retro',
  'y2k',
  'clinical_clean',
  'earthy_natural',
  'dark_mode',
  'colourful',
  'collage_scrapbook',
  'photo_led',
  'typographic',
  'brutalist'
] as const

export const backgrounds = ['light', 'dark', 'colourful', 'mixed'] as const
export const typefaces = [
  'serif',
  'sans',
  'mixed',
  'display',
  'handwritten'
] as const
export const copyLengths = ['short', 'medium', 'long'] as const

/** A longer answer is cut to fit instead of failing the whole profile. */
const text = (max: number) =>
  z.string().transform((value) => value.trim().slice(0, max).trim())
/** A list of known words: anything else the model says is dropped. */
const someOf = <T extends readonly [string, ...string[]]>(
  values: T,
  max: number
) =>
  z
    .array(z.string())
    .transform((items) =>
      [...new Set(items.map((item) => item.trim().toLowerCase()))]
        .filter((item): item is T[number] => values.includes(item))
        .slice(0, max)
    )
/** One known word: an unknown answer falls back instead of failing. */
const oneOf = <T extends readonly [string, ...string[]]>(
  values: T,
  fallback: T[number]
) => z.enum(values).catch(fallback)
const phrases = (max: number, length: number) =>
  z
    .array(z.string())
    .transform((items) =>
      [
        ...new Set(
          items
            .map((item) => item.trim().toLowerCase().slice(0, length))
            .filter(Boolean)
        )
      ].slice(0, max)
    )

export const catalogLabelsSchema = z.object({
  brand: text(100),
  industry: oneOf(industries, 'other'),
  /** Broad to specific, lower case: skincare, natural skincare, tallow skincare. */
  nicheTags: phrases(4, 40),
  /** The most specific niche, such as tallow skincare. */
  niche: text(100),
  /** What is sold or shown: face balm, digital camera, water jug. */
  productTypes: phrases(5, 40),
  audience: text(100),
  pricePoint: oneOf(pricePoints, 'unknown'),
  sendType: oneOf(sendTypes, 'unknown'),
  emailType: oneOf(catalogEmailTypes, 'other'),
  /**
   * ADM-EMAIL-CATALOG-003: does the email itself say something is new,
   * coming, live or limited? Only a yes keeps product_drop or launch. Null on
   * labels saved before this check existed.
   */
  announcesRelease: z.boolean().nullable().catch(null),
  /** The best type that is not product_drop or launch, used when it is not a release. */
  secondType: oneOf(catalogEmailTypes, 'other'),
  /** An undesigned copy brief, wireframe, draft or blank canvas: hidden from the library. */
  isCopyBrief: z.boolean().catch(false),
  sequenceRole: oneOf(sequenceRoles, 'unknown'),
  season: oneOf(seasons, 'none'),
  /** The exact moment, such as Black Friday early access or World Photo Day. */
  occasion: text(80),
  angle: oneOf(angles, 'other'),
  offerType: oneOf(offerTypes, 'none'),
  /** The offer as shown, such as 15% off with code SMILE15. Empty if none. */
  offer: text(100),
  urgency: oneOf(urgencies, 'none'),
  headline: text(140),
  primaryCta: text(50),
  tone: someOf(tones, 3),
  format: oneOf(formats, 'designed'),
  copyLength: oneOf(copyLengths, 'medium'),
  heroType: oneOf(heroTypes, 'none'),
  /** The sections from top to bottom, in the block library's words. */
  sections: someOf(blockTypes as unknown as [string, ...string[]], 16),
  mechanics: someOf(mechanics, 8),
  visualStyle: someOf(visualStyles, 3),
  palette: z
    .array(z.string())
    .transform((items) =>
      [
        ...new Set(
          items
            .map((item) => item.trim().toLowerCase())
            .filter((item) => /^#[0-9a-f]{6}$/.test(item))
        )
      ].slice(0, 5)
    ),
  background: oneOf(backgrounds, 'light'),
  typography: oneOf(typefaces, 'sans'),
  productCount: z.number().int().min(0).max(100).catch(0),
  /** How good a reference this is for other brands, 1 (weak) to 5 (great). */
  designQuality: z.number().int().min(1).max(5).catch(3),
  qualityNote: text(200),
  /** When a brand should copy this email, in a short sentence or two. */
  useWhen: phrases(3, 180),
  summary: z
    .string()
    .transform((value) => value.trim().slice(0, 400).trim())
    .pipe(z.string().min(1)),
  keywords: phrases(15, 55),
  confidence: z.number().min(0).max(1)
})

/** Named holidays that override a broader season (Halloween over autumn). */
const namedSeasons = new Set<string>([
  'black_friday',
  'cyber_monday',
  'valentines',
  'mothers_day',
  'fathers_day',
  'easter',
  'halloween',
  'back_to_school',
  'new_year'
])

/**
 * ADM-EMAIL-CATALOG-002: the season must agree with the occasion the model
 * named. A Father's Day gift guide is fathers_day, a Halloween sale is
 * halloween, whatever broader season the model picked.
 */
export function withNamedSeason<T extends { season: string; occasion: string }>(
  labels: T
): T {
  const named = seasonOf(labels.occasion)
  return named && namedSeasons.has(named) && named !== labels.season
    ? { ...labels, season: named }
    : labels
}

const releaseTypes = new Set<string>(['product_drop', 'launch'])

/**
 * ADM-EMAIL-CATALOG-003: product_drop and launch need the email to announce
 * a release. When the model says it does not, its best other type is used
 * (other when that is a release type too). Older labels (null) are kept.
 */
export function withReleaseCheck<
  T extends {
    emailType: string
    secondType: string
    announcesRelease: boolean | null
  }
>(labels: T): T {
  if (labels.announcesRelease !== false || !releaseTypes.has(labels.emailType))
    return labels
  return {
    ...labels,
    emailType: releaseTypes.has(labels.secondType) ? 'other' : labels.secondType
  }
}

export type CatalogLabels = z.infer<typeof catalogLabelsSchema>

/** The answer form the model is shown: every field, with its allowed words. */
export const catalogAnswerSchema = z.object({
  brand: z.string().max(100),
  industry: z.enum(industries),
  nicheTags: z.array(z.string()).max(4),
  niche: z.string().max(100),
  productTypes: z.array(z.string()).max(5),
  audience: z.string().max(100),
  pricePoint: z.enum(pricePoints),
  sendType: z.enum(sendTypes),
  emailType: z.enum(catalogEmailTypes),
  announcesRelease: z.boolean(),
  secondType: z.enum(catalogEmailTypes),
  isCopyBrief: z.boolean(),
  sequenceRole: z.enum(sequenceRoles),
  season: z.enum(seasons),
  occasion: z.string().max(80),
  angle: z.enum(angles),
  offerType: z.enum(offerTypes),
  offer: z.string().max(100),
  urgency: z.enum(urgencies),
  headline: z.string().max(140),
  primaryCta: z.string().max(50),
  tone: z.array(z.enum(tones)).max(3),
  format: z.enum(formats),
  copyLength: z.enum(copyLengths),
  heroType: z.enum(heroTypes),
  sections: z
    .array(z.enum(blockTypes as unknown as [string, ...string[]]))
    .max(16),
  mechanics: z.array(z.enum(mechanics)).max(8),
  visualStyle: z.array(z.enum(visualStyles)).max(3),
  palette: z.array(z.string()).max(5),
  background: z.enum(backgrounds),
  typography: z.enum(typefaces),
  productCount: z.number().int().min(0).max(100),
  designQuality: z.number().int().min(1).max(5),
  qualityNote: z.string().max(200),
  useWhen: z.array(z.string()).max(3),
  summary: z.string().max(400),
  keywords: z.array(z.string()).max(15),
  confidence: z.number().min(0).max(1)
})

export function catalogFileKind(name: string) {
  if (/\.(png|jpe?g|webp)$/i.test(name)) return 'image'
  if (/\.pdf$/i.test(name)) return 'pdf'
  return fileKind(name)
}

export const figmaTargetSchema = z.object({
  file: z.string().regex(/^[a-zA-Z0-9]{1,128}$/),
  node: z
    .string()
    .regex(/^\d{1,20}:\d{1,20}$/)
    .optional()
})

export type FigmaTarget = z.infer<typeof figmaTargetSchema>
export const figmaFrameSchema = z.object({
  id: z.string().regex(/^\d{1,20}:\d{1,20}$/),
  title: z.string().min(1).max(200)
})

export function parseFigmaTarget(input: string): FigmaTarget | null {
  try {
    const url = new URL(input.trim())
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      !['www.figma.com', 'figma.com'].includes(url.hostname)
    )
      return null
    const file = /^\/(?:design|file)\/([a-zA-Z0-9]{1,128})(?:\/|$)/.exec(
      url.pathname
    )?.[1]
    const nodes = url.searchParams.getAll('node-id')
    if (nodes.length > 1) return null
    return (
      figmaTargetSchema.safeParse({
        file,
        node: nodes.at(0)?.replace('-', ':')
      }).data ?? null
    )
  } catch {
    return null
  }
}

export function figmaLink(file: string, node?: string) {
  return `https://www.figma.com/design/${file}${node ? `?node-id=${node.replace(':', '-')}` : ''}`
}

/** An empty profile, so labels saved by an earlier version still read. */
export const emptyCatalogLabels = {
  brand: '',
  industry: 'other',
  nicheTags: [],
  niche: '',
  productTypes: [],
  audience: '',
  pricePoint: 'unknown',
  sendType: 'unknown',
  emailType: 'other',
  announcesRelease: null,
  secondType: 'other',
  isCopyBrief: false,
  sequenceRole: 'unknown',
  season: 'none',
  occasion: '',
  angle: 'other',
  offerType: 'none',
  offer: '',
  urgency: 'none',
  headline: '',
  primaryCta: '',
  tone: [],
  format: 'designed',
  copyLength: 'medium',
  heroType: 'none',
  sections: [],
  mechanics: [],
  visualStyle: [],
  palette: [],
  background: 'light',
  typography: 'sans',
  productCount: 0,
  designQuality: 3,
  qualityNote: '',
  useWhen: [],
  summary: 'Email',
  keywords: [],
  confidence: 0
} satisfies z.input<typeof catalogLabelsSchema>

export const storedCatalogLabelsSchema = z
  .preprocess(
    (value) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? { ...emptyCatalogLabels, ...value }
        : value,
    catalogLabelsSchema
  )
  .transform((labels) => withReleaseCheck(withNamedSeason(labels)))
