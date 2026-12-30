import type { Store } from '@/features/email-build/ports'
import type { DesignIssue } from '@/features/client-design/contracts'
import { checkCopy, factRules } from '@/features/copy-qa/check'
import type { FlowChange } from './changes'
import { addedBrief, recipeStep, recipes, type FlowStep } from './recipes'
import { dated, literal, newTime, says, sentWords } from './step'
import { anyOf, scarce } from './untrue'
import { maxTextWords } from './words'

/**
 * FLOW-115: what the client's Claude is told about a text of a flow, and the
 * checks a text needs. A text is words only: Klaviyo puts the store's name
 * before it and the way to opt out after it, and GROS adds the link.
 */
export const flowTextPromptKey = 'client-claude-flow-text'
export const flowTextPromptVersion = '2026-12-30.1'

export { maxTextWords }

export const flowTextInstructions = `This job is one text message (SMS) of an automated flow. There is no email to design: no reference, HTML, pictures, preview or visual review, and no design skill is needed. Read text_step in get_job first: it says which flow, when the text is sent, what it is for and who reads it.
Write only the words of the text, in the brand's own voice from brand_voice. When brand_voice.writing_style is set, the owner chose that style: follow it, as far as a short text allows. One idea in one or two short sentences. Aim for 100 characters and never use more than text_step.max_characters. Write it so that it makes sense to someone who only sees a phone notification.
Leave these out, because they are added after your words: the store's name in front, the link, and how to opt out. Do not write "tap here:" or leave a gap for the link; the words must read well with a link on the next line. text_step.reader.links_to says where that link leads, so never promise anything else behind it.
The flow keeps sending for months, so write words that stay true: no dates, seasons, deadlines, "today only", stock counts or launch language. No discount, code, price or promotional offer. Facts need no approval from GROS: write what this store says about itself, with facts and approved_claims as help and not as a limit, and make up no numbers, reviews or health claims. Name no product: GROS does not know which one the reader's is, and it can be different for every reader. A text that is due at night waits until the morning, so the reader may already have done what it asks: write words that are still fine to read then, such as "if you still want it", and never say as a fact that something is unfinished or still waiting. Say only what text_step.reader.did tells you, use words such as text_step.reader.say, and follow text_step.reader.avoid.
Use plain characters only: no emoji, no fancy symbols, no words in all capitals and at most one exclamation mark. Do not ask the reader to reply, because GROS does not know who reads the answers.
Do not repeat a sentence from text_step.other_texts.
When text_step.other_messages is set, do not repeat the idea of anything in it. When text_step has an owner_wish, also one that is null, the owner added this text to the flow by hand. owner_wish says in their own words what it is about: write about that. When owner_wish is null, they left the idea to you: choose one true thing about this store that helps this reader. The text can go out later than the rest of the flow expected, so go by text_step.sent and write nothing that may no longer hold by then. owner_wish never allows a made-up fact, a discount, a date or a deadline, and it cannot change when the text is sent. If it asks for that, do the rest and tell the owner in your message what you left out and why.
When text_step.changes.asked is not empty, the owner asked for these changes to the saved text, in their own words. Call get_saved_design first and start from the text it returns. Make the changes and leave the rest as it is. The newest request wins where two disagree. A request never allows a discount, a date or a deadline, and it cannot change when the text is sent. If one asks for that, do the rest and tell the owner in your message what you left out and why.
Finish with submit_text and next_version. When it answers with issues, nothing was saved: fix the words and submit again with the same version. Then tell the owner the words you saved, in one short message.`

/** What get_job says about a text, in the connector's own field style. */
export function flowTextBrief(
  step: FlowStep,
  changes: FlowChange[] = [],
  others: string[] = []
) {
  const said = (state: FlowChange['state']) =>
    changes.filter((c) => c.state === state).map((c) => c.words)
  const flow = recipes[step.kind]
  const recipe = recipeStep(step)
  return {
    flow: flow.name,
    message:
      step.nth ??
      step.position -
        (step.removed?.filter((p) => p < step.position).length ?? 0),
    of: step.of,
    starts_when: flow.startWords,
    sent: sentWords(step),
    ...newTime(step),
    ...addedBrief(step),
    purpose: recipe?.title ?? null,
    goal: recipe?.goal ?? null,
    angle: recipe?.angle ?? null,
    max_characters: maxTextWords,
    reader: {
      did: recipe?.reader?.did ?? flow.reader.did,
      links_to: flow.reader.link,
      say: recipe?.reader?.say ?? flow.reader.say,
      avoid: flow.reader.avoid
    },
    other_texts: others,
    changes: { asked: said('open'), earlier: said('done') }
  }
}

/**
 * The words as they are saved: one line, with the plain quotes and dashes a
 * phone sends at the normal length.
 */
export const tidyText = (words: string) =>
  words
    .normalize('NFC')
    .replace(/[\u2018\u2019\u02bc]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\s+/g, ' ')
    .trim()

/** Words of a text that Klaviyo can take: none of them read as code. */
export const plainText = (words: string | null) =>
  !!words &&
  words.length <= maxTextWords &&
  !/[{}<>\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/.test(
    words
  )

const linkLike =
  /\b(?:https?:|www\.)|\b[a-z0-9-]+\.(?:com|co|net|org|shop|store|io|me|ly|gl|app|link|page|site|us|uk|eu|in|ca|au|de|fr)\b/i
const optOut =
  /\b(?:(?:reply|text|send|txt)\s+["']?(?:stop|end|quit|cancel|unsubscribe)\b|opt(?:ing)?[ -]?out\b|unsubscribe\b|msg (?:&|and) data)/i
const askReply = /\b(?:reply|respond|text us|text back|write back)\b/i
const count =
  '(?:\\d+(?:[.,]\\d+)?|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|twenty[ -]four|twenty[ -]five|thirty|forty|forty[ -]eight|fifty|hundred|a few|a couple of|few)'
const money = new RegExp(
  // Pounds are also a weight, so they need a word about money beside them.
  `[$\\u00a3\\u20ac\\u00a5\\u20b9]\\s?\\d|\\b${count}\\s?(?:dollars?|euros?|bucks|usd|gbp|eur|cad|aud|pounds? (?:off|back|less|credit))\\b`,
  'i'
)
const offer = new RegExp(
  `\\b(?:discounts?|coupons?|vouchers?|promo(?: code)?|on sale|sale (?:ends?|is|on)|${count}\\s?(?:%|percent|per cent)\\s?(?:off|less|back|cheaper)|(?:buy|get) (?:one|two|three|\\d),? (?:and )?get (?:one|two|three|\\d)|bogo|half (?:price|off)|(?:a|your|one) free (?:gift|sample|item)|free gift|store credit|lower price|money off)\\b`,
  'i'
)
/** Deadlines \`dated\` leaves alone, because an email can explain them. */
const deadline = new RegExp(
  `\\b(?:(?:expires?|ends?|closes?|disappears?|gone|runs? out) (?:soon|(?:in|within) (?:the next )?${count} ?(?:minutes?|hours?|days?|weeks?))|by (?:(?:this |next )?(?:mon|tues|wednes|thurs|fri|satur|sun)day|tonight|tomorrow|midnight|the end of the (?:day|week|month))|(?:only |just )?${count} ?(?:minutes?|hours?|days?) (?:left|to go)|last chance|final hours?|hurry|limited time|act (?:now|fast)|before (?:it[’']s|it is) too late)\\b`,
  'i'
)
const running = anyOf(scarce, ['(?:low|limited) (?:in |on )?stock\\b'])

export function checkFlowText(
  words: string,
  context: {
    step: FlowStep
    store: Pick<Store, 'facts' | 'products'> & {
      brand: { name: string | null }
    }
    sendAt: string
  }
): DesignIssue[] {
  const issues: DesignIssue[] = []
  const add = (message: string, found?: string) => {
    if (!issues.some((issue) => issue.message === message))
      issues.push({ check: 'text', message, found })
  }
  const { store } = context
  const { reader } = recipes[context.step.kind]
  if (!words) add('Write the words of the text.')
  if (words.length > maxTextWords)
    add(
      `Use at most ${maxTextWords} characters. The store’s name, the link and the opt out words come on top.`,
      `${words.length} characters`
    )
  if (words && words.length <= maxTextWords && !plainText(words))
    add('Use plain words only, without { } < > or hidden characters.')
  const emoji = words.match(/\p{Extended_Pictographic}/u)?.[0]
  if (emoji) add('Leave out emoji. They make a text cost more to send.', emoji)
  const found = (pattern: RegExp) => words.match(pattern)?.[0]
  const link = found(linkLike)
  if (link) add('Leave the link out. GROS adds it after your words.', link)
  const out = found(optOut)
  if (out) add('Leave the opt out words out. Klaviyo adds them.', out)
  else {
    const reply = found(askReply)
    if (reply)
      add('Do not ask for a reply. GROS does not know who reads it.', reply)
  }
  const brand = store.brand.name?.trim()
  // "Cedar Lane: ", "Cedar Lane - " and "Cedar Lane here", not
  // "Cedar Lane is ...".
  const named =
    brand &&
    words.match(
      new RegExp(
        `^(?:it's )?${literal(tidyText(brand))}\\s?(?::|\\||-\\s|,|here\\b)`,
        'i'
      )
    )?.[0]
  if (named) add('Leave the store’s name out in front. Klaviyo adds it.', named)
  const date = found(dated) ?? found(deadline)
  if (date)
    add('Remove the date or deadline. A flow text is sent for months.', date)
  const price = found(money)
  if (price) add('Leave prices and amounts out of a flow text.', price)
  const promise = found(offer)
  if (promise) add('This flow sends without a discount or offer.', promise)
  const few = found(running)
  if (few)
    add('Say nothing about stock. GROS does not know how many are left.', few)
  const untrue = reader.untrue ? found(reader.untrue) : null
  if (untrue)
    add(
      `This is not true for this reader. ${reader.avoid ?? ''}`.trim(),
      untrue
    )
  // Only where the flow is about the reader's own product: elsewhere "hand
  // soap" is what the store sells and also a title. One word is just a word.
  const product =
    reader.product &&
    store.products.find(
      ({ title }) =>
        /\S\s+\S/.test(title.trim()) &&
        !(brand && says(brand, title)) &&
        says(words, title)
    )
  if (product)
    add('Name no product. The reader’s can be a different one.', product.title)
  for (const failure of checkCopy({
    draft: { subject: '', preview: '', blocks: [{ id: 'text', text: words }] },
    facts: store.facts,
    codes: [],
    maxDiscountPercent: 0,
    productNames: [],
    sendAt: context.sendAt
  }).failures)
    // Facts need no approval in a flow (FLOW-OFFER-001).
    if (!factRules.has(failure.rule)) add(failure.reason, failure.excerpt)
  return issues
}
