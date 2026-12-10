/**
 * BDI-002 (brand data intake, part 2): example emails. The owner marks
 * emails his store already sent as one he likes or one he never wants
 * again, with the reason in his own words (`brand_email_examples`, written
 * only through `mark_email_example` and `remove_email_example`). The
 * writers read them: the liked ones as the tone and approach to match
 * (never words to copy), the "never" reasons as don'ts.
 *
 * Pure: the reads are in `./examples-store`.
 */

export type ExampleVerdict = 'like' | 'never'

/** One saved example, as the Brand page shows it. */
export type EmailExample = {
  id: string
  /** The Klaviyo message id the history keeps. */
  ref: string
  subject: string | null
  sentAt: string | null
  verdict: ExampleVerdict
  reason: string
}

/** A sent email the owner can mark, newest first. */
export type SentChoice = { id: string; subject: string; sentAt: string }

/**
 * Whether the writers read an example: `used`; `gone` when the email is no
 * longer in the stored Klaviyo history (older than it keeps, or another
 * account); `over` past the newest `maxWriterExamples` of its kind;
 * `noReason` for a "never" whose reason is blank once on one line.
 */
export type ExampleUse = 'used' | 'gone' | 'over' | 'noReason'

/** One example on the card, with whether the writers read it. */
export type ShownExample = EmailExample & { use: ExampleUse }

/** The Example emails card's data. */
export type ExamplesView = {
  examples: ShownExample[]
  /** Sent emails the owner can mark, newest first. */
  choices: SentChoice[]
}

/** One example in the writer's data. */
export type WriterExample = { subject: string | null; why: string }

/** What the writers read: the owner's liked and "never" emails. */
export type OwnerExamples = {
  likes: WriterExample[]
  never: WriterExample[]
}

/** At most this many a workspace (the command refuses more). */
export const maxExamples = 60
/** At most this many of each kind go to the writer, newest first. */
export const maxWriterExamples = 8
/** Sent emails offered in the picker. */
export const maxChoices = 60

const oneLine = (text: string, max: number) =>
  text.replace(/\s+/g, ' ').trim().slice(0, max)

/**
 * A subject as the writers read it: on one line, without Klaviyo's
 * personalisation tags (`{{ first_name }}`, `{% if %}`), which copy QA
 * does not see and the writer must never copy.
 */
const writerSubject = (subject: string | null) => {
  const plain = subject
    ? oneLine(subject.replace(/\{\{[^}]*\}\}|\{%[^}]*%\}/g, ' '), 150)
    : ''
  return plain || null
}

/**
 * Which examples the writers read (`examples` newest first, as the store
 * reads them): only emails of the history the writer reads (same account;
 * `sentIds`), and at most `maxWriterExamples` of each kind. A "never" with
 * no reason left is skipped (the command requires one).
 */
export function exampleUses(
  examples: readonly EmailExample[],
  sentIds: ReadonlySet<string>
): ExampleUse[] {
  const taken = { like: 0, never: 0 }
  return examples.map((e) => {
    if (!sentIds.has(e.ref)) return 'gone'
    if (e.verdict === 'never' && oneLine(e.reason, 300).length < 3)
      return 'noReason'
    if (taken[e.verdict] >= maxWriterExamples) return 'over'
    taken[e.verdict] += 1
    return 'used'
  })
}

/** The examples for the writers: the `used` ones, each on one line. */
export function writerExamples(
  examples: readonly EmailExample[],
  sentIds: ReadonlySet<string>
): OwnerExamples | null {
  const uses = exampleUses(examples, sentIds)
  const pick = (verdict: ExampleVerdict) =>
    examples
      .filter((e, i) => e.verdict === verdict && uses[i] === 'used')
      .map((e) => ({
        subject: writerSubject(e.subject),
        why: oneLine(e.reason, 300)
      }))
  const likes = pick('like')
  const never = pick('never')
  return likes.length || never.length ? { likes, never } : null
}

/**
 * The sent emails the owner can mark: with a subject, newest first, at
 * most `maxChoices`, each once.
 */
export function sentChoices(
  sent: readonly {
    id: string
    subject: string | null
    sentAt: string
  }[]
): SentChoice[] {
  const seen = new Set<string>()
  return [...sent]
    .filter((e) => e.subject && e.subject.trim())
    .sort((a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt))
    .flatMap((e) => {
      if (seen.has(e.id)) return []
      seen.add(e.id)
      return [{ id: e.id, subject: oneLine(e.subject!, 150), sentAt: e.sentAt }]
    })
    .slice(0, maxChoices)
}
