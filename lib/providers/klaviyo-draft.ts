/**
 * The Klaviyo draft port (EML-004 part 2, for PSH-001's live adapter):
 * puts one built email into the client's Klaviyo account as a DRAFT
 * campaign. Contract agreed with the supervisor (11 Nov):
 *
 * 1. It only ever creates a draft campaign: it never schedules or sends
 *    (D17: the owner schedules in Klaviyo).
 * 2. `idempotencyKey` is one per planned email (the build's push key): the
 *    same key again returns the same campaign id, never a second draft,
 *    and updates that draft to this input's content, so Klaviyo holds the
 *    email just built (a "Try again" after a push timed out may rebuild
 *    it). A campaign that is no longer a draft (the owner scheduled or
 *    sent it) is never changed: the answer is `rejected`.
 * 3. It never throws: failures come back as codes. `rate_limited` and
 *    `unavailable` are tried again later (with `retryAfterSeconds` when
 *    Klaviyo gives one); `auth` and `rejected` are final.
 * 4. A `sample` email (built from the sample store) never reaches a real
 *    Klaviyo account: a live adapter answers `rejected` for it.
 *
 * The live pusher (PSH-001) moves the pictures into Klaviyo (VISION rule
 * 11) and checks the HTML it sends (pictures, footer tags, size); a failed
 * check comes back as `rejected` with the failing check ids. The launch
 * check on the content (QAG-001 `runReleaseQa`: links, code, products,
 * copy, dates) is the build's to run before it asks for the push; it is not
 * wired yet, and must be before the owner's write switch is turned on.
 */
export type DraftInput = {
  tenantId: string
  idempotencyKey: string
  /** The campaign's name in Klaviyo, e.g. "Tue 17 Nov · Offer". */
  name: string
  subject: string
  preheader: string
  html: string
  /** When the plan meant it to send, ISO with offset; the draft stays unscheduled. */
  plannedSendAt: string
  /** The plan's audience, by our id (lane B maps it to a Klaviyo segment). */
  audienceId: string
  excludedAudienceIds?: string[]
  /** Built from the sample store: never for a real Klaviyo account. */
  sample: boolean
  /**
   * An A/B design test (EML-005): exactly two, A first, with the same
   * subject, preheader and audience. They go into ONE draft campaign with
   * two variations sent to half the audience each and no winner picked
   * (the owner still schedules it). Without it the draft has `html` only.
   * PIC-26 part 3b: a subject test is the same with one design twice and
   * B's own `subject` (A's is `subject`).
   */
  variations?: { approach: 'A' | 'B'; html: string; subject?: string }[]
  /**
   * TXT-001e: a text email's own plain-text part (Klaviyo's tags in its
   * footer), put on its template beside the HTML. One design only: never
   * with `variations`. Without it Klaviyo makes the text part itself.
   */
  text?: string
  /**
   * The build's push lease (PSH-001): the live pusher saves each step it
   * makes in Klaviyo under it, so a run that lost its lease saves nothing
   * and two runs never both make a draft. The fake ignores it.
   */
  lease?: { build: string; token: string }
  /**
   * The build's content checks (QAG-001 `runReleaseQa`: links, code,
   * products, copy, dates) passed on this email. The live pusher refuses an
   * email without it (`release_qa`).
   */
  contentChecked?: boolean
}

export type DraftResult =
  | {
      ok: true
      campaignId: string
      sample: boolean
      /**
       * Which designs went in: both, or A only (the draft then has one
       * variation): Klaviyo refused an even test, or the draft was first
       * made with one design, or an existing message was taken over.
       * Absent when no variations were asked.
       */
      designs?: 'both' | 'A'
    }
  | {
      ok: false
      code: 'auth' | 'rate_limited' | 'unavailable' | 'rejected'
      retryAfterSeconds?: number
      /** For `rejected` by the launch check: the failing check ids. */
      checks?: string[]
      /**
       * For `rejected` by the app's own checks before or while the draft
       * goes in (never Klaviyo's own refusal of a request): why, as a
       * short code (`pushRefusalWords`, REL-084c).
       */
      reason?: string
    }

export interface DraftPusher {
  createDraft(input: DraftInput): Promise<DraftResult>
  /**
   * PICK-106: true when this input would go to the fake pusher (no Klaviyo
   * call, a sample draft). Missing: a live pusher.
   */
  fake?(input: DraftInput): boolean
}

/**
 * The fake pusher: no Klaviyo call; the same key gives the same id. Like
 * the live one it refuses variations that are not exactly A then B (or
 * that come with a plain-text part), and
 * `designs: 'A'` makes it answer as if Klaviyo refused the even test (to
 * test alternating the designs).
 */
export function fakeDraftPusher(
  options: { designs?: 'both' | 'A' } = {}
): DraftPusher & { calls: DraftInput[] } {
  const calls: DraftInput[] = []
  return {
    calls,
    fake: () => true,
    async createDraft(input) {
      calls.push(input)
      const v = input.variations
      if (
        v &&
        (v.length !== 2 ||
          v[0]!.approach !== 'A' ||
          v[1]!.approach !== 'B' ||
          input.text !== undefined)
      )
        return {
          ok: false,
          code: 'rejected',
          checks: ['variations'],
          reason: 'variations_invalid'
        }
      return {
        ok: true,
        campaignId: `sample-draft-${input.idempotencyKey}`,
        sample: true,
        ...(v ? { designs: options.designs ?? 'both' } : {})
      }
    }
  }
}
