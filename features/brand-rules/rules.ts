import type { RuleHeard } from './heard'
import { cleanWords, ruleKey, type RuleOffer } from './words'

/**
 * BRAND-RULES-001: when GROS may offer to keep something the owner said as
 * a hard rule. Most of what he says is about one email. The model decides
 * whether it is more than that and has to show the owner's own words for
 * it; code checks those words and drops the offer when they are not there.
 * Nothing is saved before the owner says yes.
 */
export const ruleInstructions = `HARD RULES OF THE BRAND (the field rule):
The owner's saved hard rules, when there are any, are given to you as the store owner's hard rules. Always keep to them. When he asks for something that breaks one, say so in one short sentence and ask whether this is an exception.
rule offers to keep something he just said as a new hard rule for every future email of this brand. The app shows him the rule with a yes and a no, so it interrupts him. It is null in almost every reply, about 99 of 100. When in doubt, null.
Set it only when his latest message is a lasting instruction about how his emails must or must never be, one that still holds for another email, about another product, months from now. because is "said_always" when he says so himself, with words such as never, always, in all our emails, from now on, we don't do that as a brand, or make it a rule. because is "said_again" when the latest message corrects the same thing he already corrected about another email or draft earlier in this conversation; earlier_quote then holds his words from that time.
Never for: a wish about this email, campaign, flow, product, audience or date; a choice of offer, code or percent for one email; feedback on one draft, such as shorter, warmer or another photo, said once; a fact, a question, an opinion or a passing mood; something already in his hard rules or in rules_turned_down, also in other words. The highest discount he allows is a setting on Brand, Offers, not a rule: name that place in one sentence instead.
"I don't want 20% off in this email" is about this email: null. "This sounds too salesy" is about this draft: null. "Never say 'cheap' about us" is a rule: kind dont, rule "Never say “cheap”.", words ["cheap"], because "said_always". "We never discount the gift box" is a rule: kind dont, rule "Never discount the gift box.", words [].
rule: one short, clear sentence in the owner's language, only what he said, never made wider. words: only when he bans exact words or phrases, those words as he wrote them; otherwise []. quote: his exact words from the latest message that make it a lasting instruction, copied letter by letter. earlier_quote is null unless because is "said_again".
Whatever you do with rule, also do what he asked for now. Your reply text never mentions the offer, never asks about it and never says that a rule was saved. When he wants to see, change or remove his rules, they are on Brand, Do's and don'ts.`

const plain = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()

/** What the model heard as an offer to show; null when it does not hold. */
export function ruleOffer(
  heard: RuleHeard | null | undefined,
  said: {
    latest: string
    /** The owner's earlier messages in this conversation. */
    earlier: readonly string[]
    /** Rules he has, turned down, or was offered here already. */
    known: readonly string[]
  }
): RuleOffer | null {
  if (!heard) return null
  const latest = plain(said.latest)
  const earlier = said.earlier.map(plain)
  const quote = plain(heard.quote)
  if (quote.length < 2 || !latest.includes(quote)) return null
  if (heard.because === 'said_again') {
    const before = plain(heard.earlier_quote ?? '')
    if (before.length < 2 || !earlier.some((m) => m.includes(before)))
      return null
  }
  const rule = heard.rule.replace(/\s+/g, ' ').trim()
  if (rule.length < 5) return null
  const key = ruleKey(rule)
  if (said.known.some((k) => ruleKey(k) === key)) return null
  // Only words he wrote himself are ever banned.
  const his = [latest, ...earlier].join('\n')
  return {
    id: crypto.randomUUID(),
    kind: heard.kind,
    rule,
    words:
      heard.kind === 'dont'
        ? cleanWords(heard.words).filter((w) => his.includes(plain(w)))
        : [],
    said: heard.quote.replace(/\s+/g, ' ').trim()
  }
}
