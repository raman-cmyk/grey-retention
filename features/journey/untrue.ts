/**
 * What an email of a flow may never say, because GROS cannot promise or know
 * it (FLOW-109 to FLOW-114). Plain lists of patterns, put together per reader
 * in recipes.ts and recipes-more.ts.
 */
export const anyOf = (...lists: string[][]) =>
  new RegExp(
    lists
      .flat()
      .map((words) => `\\b(?:${words})`)
      .join('|'),
    'i'
  )

/** A question about it says nothing: "Not sure about your first order?" */
export const firstOrder = ['your first (?:order|purchase)\\b(?![^.!?\\n]*\\?)']

/** A code or a gift GROS does not know of; a gift guide is fine. */
export const codes = [
  'your (?:(?:exclusive|special|welcome back|comeback|promo|discount|coupon) )*(?:code|discount|coupon)\\b',
  '(?:a|an) (?:(?:exclusive|special|little|promo|discount|coupon) )*(?:code|discount|coupon) (?:for you|inside)\\b',
  'use (?:the |this |my )?code\\b',
  'welcome back (?:offer|code|discount|gift)\\b',
  "(?:claim|open|unwrap|here(?:[’']s| is)) your (?:free )?gift\\b(?! (?:guide|list|card|box|set|wrap|bag|idea|finder)s?\\b)",
  'your (?:free )?gift (?:is|awaits|inside)\\b'
]

/** A goodbye: the store keeps writing. */
export const goodbyes = [
  "(?:(?:this|it) (?:is|will be)|(?:it|here|this)[’']s|this[’']ll be) the (?:very )?(?:last|final) (?:e-?mail|message|note)\\b(?! (?:bag|book|board|card|pad)s?\\b)",
  '(?:our|my|one) (?:very )?(?:last|final) (?:e-?mail|message)\\b(?! (?:bag|book|board|card|pad)s?\\b)',
  'good-?bye\\b(?! to\\b)',
  '(?:remove|removing|take|taking|drop|dropping) (?:you|your (?:name|address|e-?mail)) (?:from|off) (?:our|the|this|my) (?:(?:e-?mail|mailing) )?(?:list|e-?mails)\\b',
  '(?:be|being|been|get) (?:removed|taken|dropped) (?:from|off) (?:our|the|this|my) (?:(?:e-?mail|mailing) )?(?:list|e-?mails)\\b',
  'stop (?:e-?mailing|writing to|sending) you\\b',
  'stop sending e-?mails\\b',
  "(?:we|i)(?: will|[’']ll) (?:stop (?:e-?mailing|writing)|(?:no longer|not|never) (?:e-?mail|write to) you)\\b",
  'no longer hear from us\\b',
  "(?:won[’']t|will not|will never) (?:e-?mail|write to|hear from) (?:you|us) (?:again|any ?more)\\b"
]

/** Said as a fact: "once it has arrived" and a question are fine. */
const stated = (words: string) =>
  `(?<!\\b(?:once|when|whenever|whether|if|until|unless|after|before|as soon as)\\b[^.!?,;:\\n]{0,60}\\b)(?:${words})\\b(?![^.!?\\n]*\\?)`
const box = '(?:order|package|parcel|box|it)'

export const sentAlready = [
  '(?:has|have) (?:already |just |now )?(?:been )?(?:shipped|sent out)',
  '(?:was|were) (?:already |just )?shipped',
  `${box}(?:[’']s)? (?:already |just |now )?shipped`,
  "(?:is|are|\\w+[’'](?:s|re)) (?:already |now |just )?on (?:its|the|their) way",
  "(?:we|we[’']ve|we have) (?:already |just |now )?(?:shipped|sent|delivered) (?:your|the) (?:order|package|parcel|box)"
].map(stated)

export const arrivedAlready = [
  '(?:has|have) (?:already |just |now )?(?:been )?(?:delivered|arrived)',
  '(?:was|were) (?:already |just )?delivered',
  `${box}(?:[’']s)? (?:already |just |now )?arrived`
].map(stated)

/** When it ships or arrives: GROS never knows. */
export const onADay = [
  '(?:ships?|shipping|arrives?|arriving|leaves|be there|get there|be with you|delivered|charged?|renews?) (?:by |on |in |within |around )?(?:about |just |the next |a few |a couple of )?(?:today|tonight|tomorrow|this week|next week|(?:mon|tues|wednes|thurs|fri|satur|sun)day|\\d+ (?:to \\d+ )?(?:hours?|(?:business |working )?days?|weeks?)|(?:one|two|three|four|five|seven|ten) (?:hours?|(?:business |working )?days?|weeks?)|(?:hours|days))\\b'
]

/** Of a sold-out product that is back: how many there are, or that one waits. */
export const stockClaims = [
  '(?:saved|reserved|held|put aside|set aside) (?:one |it )?for you\\b',
  '(?:only|just) (?:a few|a handful|\\d+) (?:left|remain|in stock)',
  '(?:selling|going) fast\\b',
  'almost (?:gone|sold out)\\b',
  "(?:will|won[’']t|going to) (?:sell out|last long)\\b"
]
