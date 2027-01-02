import 'server-only'
import { z } from 'zod'

const serverEnvironmentSchema = z.object({
  AUTH_MODE: z.enum(['supabase', 'demo']).default('supabase'),
  ADAPTER_MODE: z.enum(['fake', 'real']).default('fake'),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  DATABASE_URL: z.string().min(1).optional(),
  CREDENTIALS_ENCRYPTION_KEY: z.string().min(32).optional(),
  CRON_SECRET: z.string().min(32).optional(),
  KLAVIYO_API_REVISION: z.string().default('2026-10-15'),
  // KLV-001: exactly `live` (the owner's decision, set in Vercel) checks
  // keys with Klaviyo; anything else, or nothing, is sample. Any value is
  // accepted so a typo never breaks other pages
  // (features/connections/live-klaviyo.ts).
  KLAVIYO_MODE: z.string().optional(),
  /** The owner's switch for writing drafts into Klaviyo (PSH-001): `live`, with KLAVIYO_MODE=live. */
  KLAVIYO_DRAFT_PUSH: z.string().optional(),
  /**
   * KLV-LOCK-001: the Klaviyo write lock, server-only (never NEXT_PUBLIC).
   * Locked unless exactly `unlocked` (or `only:…`, for one key); it wins over KLAVIYO_MODE and
   * KLAVIYO_DRAFT_PUSH. Read at each request by `klaviyoWritesUnlocked`,
   * never from this cached parse (docs/KLAVIYO_WRITE_LOCK.md).
   */
  KLAVIYO_WRITE_LOCK: z.string().optional(),
  /** `on` lets "Create email" ask the AI agents (REL-AI part 2), with a live model; the owner's switch, off by default. */
  EMAIL_BUILD_AGENTS: z.string().optional(),
  /** `off` hides Build on the Flows page (FLOW-102); on by default since the owner's "build it" of 29 Dec 2026 (FLOW-LOOK-001). */
  JOURNEY_BUILD: z.string().optional(),
  /** `on` shows Save in Klaviyo on a built flow (FLOW-103); the owner's switch, off by default. The write lock still decides whether anything is written. */
  JOURNEY_SAVE: z.string().optional(),
  /** `on` shows Turn on and Turn off on a flow GROS saved in Klaviyo (FLOW-104); the owner's switch, off by default. The write lock still decides whether anything is written. */
  JOURNEY_TURN_ON: z.string().optional(),
  /** `on` enables metered planning from the owner's action; off by default. */
  STRATEGY_AGENTS: z.string().optional(),
  /** `on` lets "Create email" design its heroes as pictures (DST-006, D25), with the agents on; the owner's switch, off by default. */
  DESIGN_STUDIO: z.string().optional(),
  /** `on` lets Copy in "Use this design" copy the chosen email's design 1:1 for the brand (DES-ENGINE-002b2); off by default. */
  DESIGN_LIBRARY_COPY: z.string().optional(),
  /** `on` turns on "Add your own email" and copying an uploaded design (DES-ENGINE-003); off by default. */
  DESIGN_UPLOAD_COPY: z.string().optional(),
  /** `on` lets a Scratch email pick its sections from the block library (DES-ENGINE-004b); off by default. */
  DESIGN_LIBRARY_SCRATCH: z.string().optional(),
  /** `live` reads real brand websites (ONB-101); the owner's switch, off by default. */
  SITE_READER_MODE: z.string().optional(),
  /** The owner's switch for connecting Shopify stores, read only (SHOPIFY-ACCESS): `live`. */
  SHOPIFY_MODE: z.string().optional(),
  /** `on` once Shopify gives GROS early access to its sign-in (its MCP server). */
  SHOPIFY_SIGN_IN: z.string().optional(),
  SHOPIFY_MCP_URL: z.string().optional(),
  /** The app Shopify gives GROS for signing in, when it gives one. */
  SHOPIFY_MCP_CLIENT_ID: z.string().optional(),
  SHOPIFY_MCP_CLIENT_SECRET: z.string().optional(),
  /** META-ADS-001: the Meta app owners connect their ad accounts through (read only); unset, Meta is off. */
  META_APP_ID: z.string().optional(),
  META_APP_SECRET: z.string().optional(),
  /** Optional: a Facebook Login for Business configuration id (else `scope=ads_read`). */
  META_LOGIN_CONFIG_ID: z.string().optional(),
  META_GRAPH_VERSION: z.string().optional(),
  /**
   * GROS-CREDITS-001: buying credits by card (lib/providers/payments.ts).
   * Off until both Stripe values are set; the key says test or live mode.
   */
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  /** `fake`: sample payments for local runs; refused on a deployed app. */
  PAYMENTS_MODE: z.string().optional(),
  AI_DEFAULT_PROVIDER: z.string().default('fake'),
  ANTHROPIC_API_KEY: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  GOOGLE_GENERATIVE_AI_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_LABEL_MODEL: z.string().optional(),
  GEMINI_COPY_MODEL: z.string().optional(),
  GEMINI_PLAN_MODEL: z.string().optional(),
  GEMINI_REVIEW_MODEL: z.string().optional(),
  GEMINI_TIMEOUT_MS: z.string().optional(),
  DEEPSEEK_API_KEY: z.string().optional(),
  // Inspiration inbox (INB-001): read by features/inbox/config.ts, which
  // checks the values and never logs them. `fake` (default) or `gmail_imap`.
  INBOX_TRANSPORT: z.string().optional(),
  INBOX_IMAP_USER: z.string().optional(),
  INBOX_IMAP_APP_PASSWORD: z.string().optional(),
  INBOX_EXTRA_IMAP_USER: z.string().optional(),
  INBOX_EXTRA_IMAP_APP_PASSWORD: z.string().optional(),
  INBOX_MANUAL_IMAP_USER: z.string().optional(),
  INBOX_MANUAL_IMAP_APP_PASSWORD: z.string().optional()
})

let parsedEnvironment: z.infer<typeof serverEnvironmentSchema> | undefined

export function getServerEnvironment() {
  parsedEnvironment ??= serverEnvironmentSchema.parse(process.env)
  return parsedEnvironment
}

/**
 * KLV-LOCK-001: whether the server environment releases the Klaviyo write
 * lock: only `KLAVIYO_WRITE_LOCK` set to exactly `unlocked`. Missing,
 * empty, spaced, another case or any other word stays locked. Read from
 * the environment at every call (never cached), and nothing a caller
 * passes changes it. Only a separate, explicit owner instruction may set
 * it; connecting a full-access key is not that instruction.
 */
export function klaviyoWritesUnlocked(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.KLAVIYO_WRITE_LOCK === 'unlocked'
}

/**
 * FLOW-125: the lock released for one Klaviyo key, and no other:
 * `only:pk_ABCDE:WXYZ`, the first 8 and the last 4 characters of the key as
 * Settings shows them (its dots may stay). Null for any other value.
 */
export function klaviyoOneKey(
  env: Record<string, string | undefined> = process.env
): { start: string; end: string } | null {
  const [, start, end] =
    /^only:(pk_[A-Za-z0-9]{5})(?::|•{8})([A-Za-z0-9]{4})$/.exec(
      env.KLAVIYO_WRITE_LOCK ?? ''
    ) ?? []
  return start && end ? { start, end } : null
}

/**
 * Whether a request with this key may change something in Klaviyo. Code that
 * does not hold the key asks `klaviyoWritesUnlocked`, and stays locked while
 * only one key is released.
 */
export function klaviyoKeyUnlocked(
  apiKey: string,
  env: Record<string, string | undefined> = process.env
): boolean {
  if (klaviyoWritesUnlocked(env)) return true
  const one = klaviyoOneKey(env)
  return (
    one !== null &&
    apiKey.length > one.start.length + one.end.length &&
    apiKey.startsWith(one.start) &&
    apiKey.endsWith(one.end)
  )
}
