/**
 * PRIVACY-PUBLISH: the published Privacy Policy at `/privacy`.
 *
 * Written from what the app really does with data (its tables, storage,
 * providers and jobs). The fields the draft left for Raman were filled with
 * plain defaults on his instruction (8 Dec 2026, "you do it"), so the page
 * can be given to Meta for the `ads_read` App Review. Change a default here
 * and the page changes with the next deploy.
 */

import { defaultBrandPresentation } from '@/lib/branding/presentation'
import type { PolicyDraft } from './drafts'

const product = defaultBrandPresentation.productName

/** Who runs the service, as published. */
export const privacyOperator = 'Grey Ecom Marketing LLC'

/** Where privacy questions and requests go. */
export const privacyContact = 'raman@greyemails.com'

/** The date the published text was last changed. */
export const privacyUpdated = '27 December 2026'

export const privacyPolicy: PolicyDraft = {
  title: 'Privacy Policy',
  sections: [
    {
      heading: 'Who we are',
      paragraphs: [
        `${product} (also called GROS) is run by ${privacyOperator}. For any privacy question or request, email ${privacyContact}.`,
        `This policy was last updated on ${privacyUpdated}.`
      ]
    },
    {
      heading: 'What we keep',
      paragraphs: [
        'Your account: your email address, the name, job title and phone you add to your profile, your sign-in, the workspaces you belong to and your role in each, and invitations you send or receive.',
        'Your store, as you connect it: your Klaviyo key, kept encrypted and never shown again after you save it (a masked hint of its first and last characters stays to tell you which key it was); your Klaviyo account’s name, website, country, currency and time zone; what we read from Klaviyo with it (your lists and segments, campaigns, flows, the emails you sent and their results, and your catalog); your orders, read to count which products sell, of which we keep the counts, not the orders; and the email drafts, templates and pictures we put into your Klaviyo account. Nothing is ever sent or scheduled from your account by us: drafts wait for you.',
        'What we learn about your brand: what our readers find on your own website and public pages (your logo, fonts, colours, photos, product facts and customer reviews), the brand book made from them, and the corrections you make to it.',
        'Your settings and plans: your maximum discount and discount codes, revenue goal, holidays, the 15-day plans and the emails made from them, the rules learned from results, and a record of who changed your discount, codes, Klaviyo connection or team.',
        'How the AI team worked: each run’s steps, the reasons when something fell back to a safer choice, and how much AI each workspace used (counts and costs, for the usage caps).',
        'What you send us: your messages to GROS (the app’s AI chat), your support and feature requests, the files you upload (pictures and zip files) and the email files you import.',
        'Inspiration emails: marketing emails from other brands that arrive in our shared inspiration inbox, the pictures in them and what our readers note about their layout. These are other companies’ public newsletters, not your customers’ data.'
      ]
    },
    {
      heading: 'Your Meta (Facebook) ad account',
      paragraphs: [
        'If you choose to connect your brand’s Meta ad account, you sign in with Facebook and allow GROS one permission: ads_read, which lets us read ad accounts you own or manage. We never ask to create, change, pause or delete ads, and we never do.',
        'What we read: your Facebook user ID (to know which person connected), the ad accounts you can choose from (their ID, name, currency and status), and, for the one account you choose, the ads that are running or spent in the last 30 days: their words, link and format, and their results (spend, impressions, clicks, purchases and purchase value). We read it when you connect and again about once a week.',
        'What we keep: the access token Meta gives us, encrypted in our database’s secret store and never shown in the app; which ad account you chose; and what GROS learned from the ads (for example which ads spent the most and which brought purchases), used to plan and write your emails. The words of your ads may be sent to our AI provider (Google Gemini) to understand your offers and messages; your results are worked out by our own code.',
        'We use this data only to give you the service. We do not sell it, share it with other brands, or use it for advertising.',
        'You can disconnect Meta at any time in Settings → Connections → Meta ads: we delete the access token at once and stop reading. What GROS already learned from the ads stays until you ask us to delete it or you delete your workspace. You can also remove GROS in your Facebook settings under Business integrations.'
      ]
    },
    {
      heading: 'Your Shopify store',
      paragraphs: [
        'If you choose to connect your Shopify store, you give GROS the Client ID and Client secret of an app you make for your own store, or you sign in with Shopify where we offer it. We need to read products and discounts, and to add discounts only if you want GROS to make discount codes for you: you choose what your own app may read, and Shopify shows what a sign-in allows before you accept it. We never read your orders or customers from Shopify, and we change nothing in your store, with one exception: when the owner or an admin of your workspace presses the button to make a discount code, we add that code to your store.',
        'What we read: your store’s name, address and currency; your products (their names, links, pictures, prices, dates and how many are left); and your discount codes (whether they work, how much they give and when they start and end). We read it when you connect, about once a week for all products, about once an hour for stock, prices and codes, and when you ask GROS about them in the chat.',
        'What we keep: the secret or sign-in, encrypted in our database’s secret store and never shown in the app; the last four characters of the Client ID, to tell you which key it was; your store’s name, address and currency; your products; and, for each code you added in GROS, whether it works, how much it gives and its dates. We use it only to plan and make your emails and popups, and to answer your questions in the chat. What GROS uses of it for that (for example a product’s name, price and how many are left) is sent to our AI provider (Google Gemini).',
        'You can disconnect Shopify at any time in Settings → Connections → Shopify: we delete the secret or sign-in at once and stop reading. Products we already know stay until you ask us to delete them or you delete your workspace. You can also delete the app in Shopify.'
      ]
    },
    {
      heading: 'Your customers’ data',
      paragraphs: [
        'We do not copy your subscriber list. Emails are built for your Klaviyo lists and segments, chosen by their names; Klaviyo sends them, to the people you chose, when you schedule them. Results we read back are totals per email and per link (people reached, opens, clicks, orders, revenue), not a list of who opened.',
        'From your public review pages we keep the reviews worth quoting, with the reviewer’s name as the page shows it, and the addresses of photos customers posted with their reviews (at most 12 a read).',
        `A quoted review may show the reviewer’s name as it appears on the public review page. Anyone who wants a review, name or photo removed from what we keep can email ${privacyContact}, and we remove it.`
      ]
    },
    {
      heading: 'Who processes it for us',
      paragraphs: [
        'Supabase: our database, sign-in and private file storage.',
        'Vercel: hosts the app and runs its background jobs.',
        'Google (Gemini): the AI that reads, plans, writes and checks, when it is switched on. What we send it: your brand’s material, the text of your customers’ reviews (without their names), the emails your store sent before, the words of your Meta ads if you connect them, the products, stock and discount codes of your Shopify store if you connect it, the email being made, and other brands’ newsletters from the inspiration inbox (to label their layouts).',
        'OpenAI: a second AI provider, off unless switched on, and the older email-rewriting tool when a workspace uses it.',
        'Klaviyo: your own account, through the key you give us.',
        'Meta: your own ad account, read through the permission you give us.',
        'Shopify: your own store, read through the key or sign-in you give us.',
        'Google (Gmail): the shared inbox where inspiration emails arrive.',
        'GitHub: runs scheduled jobs that draw pictures of emails in a browser: designed sections of your emails and other brands’ inspiration emails.',
        'Each provider handles the data under its own published terms for business customers. We use the paid business APIs of Google and OpenAI, whose terms say that data sent through them is not used to train their models.'
      ]
    },
    {
      heading: 'How long we keep it',
      paragraphs: [
        'We keep your data while your account or workspace is open, because the app needs it to plan and make your emails.',
        `When you delete a workspace or your account, or ask us to by emailing ${privacyContact}, we delete its data within 30 days, except what the law requires us to keep. Copies in backups are removed as the backups expire.`
      ]
    },
    {
      heading: 'Your rights',
      paragraphs: [
        `Wherever you live, you can ask to see, correct, export or delete your personal data, or object to how we use it, by emailing ${privacyContact}. We answer within 30 days. This includes your rights under the GDPR and UK GDPR (if you are in the EU or UK) and the CCPA (if you are in California). We do not sell or share personal information for advertising.`,
        'You can disconnect Klaviyo at any time in Settings: we then stop reading from it and delete the key we keep (it still works in Klaviyo until you delete it there). Drafts, templates and pictures already in Klaviyo stay in your account.',
        'You can disconnect Meta or Shopify at any time in Settings, as described above.',
        'If you are unhappy with our answer, you can complain to your local data protection authority.'
      ]
    },
    {
      heading: 'Cookies',
      paragraphs: [
        'We use only the cookies the app needs: to keep you signed in, to remember which workspace you are in, to remember whether you folded the side menu (kept for a year), and, for ten minutes while you connect Meta or sign in with Shopify, to check that the sign-in that comes back is yours. We use no analytics or advertising cookies or tools.'
      ]
    },
    {
      heading: 'Changes',
      paragraphs: [
        'If we change this policy, we publish the new text here and update the date above.'
      ]
    }
  ]
}
