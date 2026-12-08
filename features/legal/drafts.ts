/**
 * POLICY-DRAFT: the draft of the Terms (the Privacy Policy is published,
 * see `privacy.ts`), written from
 * what the app really does with data (its tables, storage, providers and
 * jobs), with every business fact not yet confirmed as a visible
 * `[NEEDS RAMAN: …]` field. Nothing here is invented: no retention
 * period, no promise about model training, no vendor agreement. They are
 * drafts: shown only with `LEGAL_DRAFTS=on`, never linked from sign-up,
 * until Raman confirms each field (docs/legal/CHECKLIST.md).
 */

import { defaultBrandPresentation } from '@/lib/branding/presentation'

const product = defaultBrandPresentation.productName

/** A field only Raman can fill, shown as it is. */
export const needs = (what: string) => `[NEEDS RAMAN: ${what}]`

/** Who runs the service: not confirmed (the first checklist item). */
export const operator = needs('confirm legal entity and registered address')

export type PolicySection = { heading: string; paragraphs: string[] }
export type PolicyDraft = {
  title: string
  /** Shown at the top of the page when it is still a draft. */
  draftNotice?: string
  sections: PolicySection[]
}

const draftNotice =
  'Draft for review. This page is not in force and is not linked from sign-up. Every [NEEDS RAMAN: …] field must be confirmed before it is published.'

export const termsDraft: PolicyDraft = {
  title: 'Terms of Service (draft)',
  draftNotice,
  sections: [
    {
      heading: 'The service',
      paragraphs: [
        `${product} is provided by ${operator}. By creating an account you agree to these terms. ${needs('publication date and the version of these terms')}`,
        `${product} plans and makes marketing emails for your store and puts them into your own Klaviyo account as drafts. You decide what is scheduled and sent; we never send or schedule an email for you.`
      ]
    },
    {
      heading: 'Your account and your store',
      paragraphs: [
        'You are responsible for the store you connect and for the Klaviyo key you give us, and for having the right to use your brand’s material, products and customer reviews in your emails.',
        'You check each draft before you schedule it: its words, offers, prices and codes. The app checks them too (your maximum discount, real codes, unsubscribe link, spam and accessibility checks), but the email you send is yours.'
      ]
    },
    {
      heading: 'Inspiration from other brands',
      paragraphs: [
        'The app learns layouts from other brands’ public marketing emails. It is built not to copy another brand’s words, logo, products or photos into your email, and checks for another brand’s logo in its designs; check each draft as you would any email.'
      ]
    },
    {
      heading: 'Fees',
      paragraphs: [`${needs('prices, billing, trials and refunds, if any')}`]
    },
    {
      heading: 'AI and its limits',
      paragraphs: [
        'Parts of the work are done by AI models. They can make mistakes; every email is checked by code before it reaches your Klaviyo account, and is made again in a safer way, or not sent to Klaviyo at all, when a check fails.',
        `${needs('limit of liability and disclaimer wording')}`
      ]
    },
    {
      heading: 'Ending the service',
      paragraphs: [
        `You can disconnect Klaviyo at any time. ${needs('how an account is closed, what is deleted, and on what notice we may suspend or end an account')}`
      ]
    },
    {
      heading: 'Law and disputes',
      paragraphs: [`${needs('governing law and where disputes are heard')}`]
    }
  ]
}

/** The drafts are shown only with the owner's switch on. */
export const legalDraftsOn = (env: NodeJS.ProcessEnv = process.env) =>
  env.LEGAL_DRAFTS?.trim() === 'on'

/** Every field still needed, in page order (the checklist lists them). */
export function missingFields(draft: PolicyDraft) {
  return draft.sections.flatMap((s) =>
    s.paragraphs.flatMap((p) =>
      [...p.matchAll(/\[NEEDS RAMAN: ([^\]]+)\]/g)].map((m) => m[1]!)
    )
  )
}
