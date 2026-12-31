/**
 * ABT-001: one shape for every A/B test in GROS, wherever its numbers are
 * kept. Popup tests stay in `popup_tests`, a campaign's test is in Klaviyo,
 * and a flow's split is in `flow_ab_tests`. The A/B tests page only reads
 * this shape. Pure: safe in the browser.
 */
export type AbKind = 'popup' | 'popup_offer' | 'flow' | 'campaign'
export type AbGoal = 'signups' | 'orders' | 'clicks'
export type AbSide = {
  key: 'a' | 'b'
  /** What this side shows, in the owner's words: "15% off". */
  label: string
  /** How many people got this side; null: not known, never zero. */
  people: number | null
  /** How many of them did what the test counts; null: not known. */
  goals: number | null
  /** What it sold; not set or null: not known. */
  sales?: number | null
}
export type AbTest = {
  id: string
  kind: AbKind
  /** What is tested: "10% off or free shipping". */
  name: string
  /** The popup, flow or campaign it runs in. */
  place: string
  /** Where the owner opens it. */
  href: string
  /**
   * `draft`: made, nobody sees it yet. `running`: collecting. `answer`:
   * finished with a fair result (`winner` null: no real difference).
   * `ended`: stopped without one.
   */
  status: 'draft' | 'running' | 'answer' | 'ended'
  startedAt: string | null
  endedAt: string | null
  goal: AbGoal
  sides: [AbSide, AbSide]
  /** Only ever set with status `answer`. */
  winner: 'a' | 'b' | null
  /** One short line on where it stands or why it ended. */
  words: string
}
