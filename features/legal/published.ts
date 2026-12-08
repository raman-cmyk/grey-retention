/**
 * PRIVACY-001: the short Privacy Policy that is public at /privacy while the
 * full policy (./drafts.ts) is still being finished. It states only what the
 * app really does today; the owner read and confirmed it before publishing.
 * Meta's App Review needs a public policy that says what is read from Meta
 * and how a person has it deleted.
 */

import { defaultBrandPresentation } from '@/lib/branding/presentation'
import type { PolicyDraft } from './drafts'

const product = defaultBrandPresentation.productName
export const privacyContact = 'raman@greyemails.com'

export const privacyPolicy: PolicyDraft = {
  title: 'Privacy Policy',
  sections: [
    {
      heading: 'Who we are',
      paragraphs: [
        `${product} (also called GROS) plans and makes marketing emails for online stores and puts them into the store’s own Klaviyo account as drafts. Contact for privacy questions: ${privacyContact}.`,
        'This policy was last updated on 9 December 2026.'
      ]
    },
    {
      heading: 'What we keep',
      paragraphs: [
        'Your account: your email address, the profile details you add, your sign-in, and the workspaces you belong to.',
        'Your Klaviyo account, when you connect it: your key, kept encrypted, and what we read with it (lists and segments, campaigns, flows, the emails you sent and their results, and your catalog). We do not copy your subscriber list.',
        'Your brand: what we read from your own website and public pages (logo, fonts, colours, photos, product facts and customer reviews) and the brand notes made from them.',
        'What you send us: your messages to GROS, the files you upload and your settings.'
      ]
    },
    {
      heading: 'Meta (Facebook and Instagram) ad accounts',
      paragraphs: [
        'If you choose to connect Meta, you sign in with Facebook and pick one ad account. We ask Meta only for permission to read your ads (ads_read). We never create, change, pause or delete ads, campaigns, budgets or ad accounts.',
        'What we read: your Meta user ID, the names, IDs and currencies of your ad accounts, and for the ad account you chose, your ads (their name, text, headline, link, format, status and start date) and their results for the last 30 days (spend, impressions, clicks, purchases and purchase value). We read once when you connect and then once a week.',
        'What we keep: your access token, stored encrypted and never shown in the app; the ad account you chose; and the notes we make from your ads (for example which message or offer got the best results). The notes are used only to write emails for your own store. We do not sell this data, share it with other customers, or use it for advertising.',
        'The AI that writes your emails may receive the text of your ads and their results, never your access token.'
      ]
    },
    {
      heading: 'Who processes data for us',
      paragraphs: [
        'Supabase (database, sign-in and private file storage), Vercel (hosting and background jobs), Google Gemini and OpenAI (the AI that reads and writes, when switched on), GitHub (scheduled jobs), Klaviyo (your own account, through your key) and Meta (your own ad account, through your sign-in).'
      ]
    },
    {
      heading: 'Deleting your data',
      paragraphs: [
        'Meta: in GROS, open Settings, then Connections, then Meta ads, and click Disconnect. We delete your access token straight away and stop reading your ads. You can also remove GROS from your Facebook account under Settings, then Business integrations.',
        'Klaviyo: in Settings, disconnect Klaviyo. We delete the key we keep and stop reading.',
        `Everything else, or all of it at once: email ${privacyContact} from the address you sign in with and ask us to delete your data. We delete it, including what we read from Meta, and tell you when it is done.`
      ]
    },
    {
      heading: 'Cookies',
      paragraphs: [
        'We use only the cookies the app needs: to keep you signed in, remember your workspace and remember whether you folded the side menu. We use no analytics or advertising cookies.'
      ]
    }
  ]
}
