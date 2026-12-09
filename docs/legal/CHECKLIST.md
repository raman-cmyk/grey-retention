# Legal pages: what Raman must confirm

The **Privacy Policy is published** at `/privacy` (PRIVACY-PUBLISH, `features/legal/privacy.ts`): on 8 Dec 2026 Raman asked Claude to fill its fields with plain defaults (operator "Grey Emails (greyemails.com)", since corrected by Raman on 9 Dec 2026 to his legal entity "Grey Ecom Marketing LLC", contact raman@greyemails.com, deletion within 30 days, GDPR/UK GDPR/CCPA rights by email, providers' business terms, no training on paid APIs, no analytics) and to add the Meta ad account section, so Meta's App Review for `ads_read` can link to it. Change any default in `privacy.ts`; the Privacy lines below are kept as the list of defaults to re-check.

The Terms of Service are still a **draft** (POLICY-DRAFT, `features/legal/drafts.ts`). They show only with `LEGAL_DRAFTS=on`, are never indexed and are **not linked from sign-up**. Each Terms line below is a `[NEEDS RAMAN: …]` field. Nothing in the Terms is published until every line is confirmed; an entity, address or promise that is not confirmed is never published.

## Both pages

1. **Confirm the legal entity and its registered address.** Not confirmed: no entity name or address is used anywhere until Raman confirms both.
2. The publication date (and, for the Terms, a version).

## Privacy Policy (published with defaults, re-check)

3. The privacy contact email.
4. Whether a customer's name or initial may appear with a quoted review or photo, and how a customer asks for removal (the app keeps the reviewer's name as their page shows it, and the addresses of customers' review photos).
5. The signed data processing agreements, if any, with each provider: Supabase, Vercel, Google (Gemini and Gmail), OpenAI, Klaviyo, GitHub.
6. Whether any provider may use the data to train its models, as its agreement states.
7. How long each kind of data is kept, and what happens to it when an account or a workspace is deleted.
8. Which laws apply (for example GDPR, UK GDPR, CCPA), and how a person asks to see, correct or delete their data.
9. That no analytics or advertising tools are added (none were found in the code; the app's own cookies are sign-in, the current workspace and the side menu's state), or a list of them.

## Terms of Service

10. Prices, billing, trials and refunds, if any.
11. The limit of liability and the disclaimer wording.
12. How an account is closed, what is deleted, and on what notice an account may be suspended or ended.
13. The governing law, and where disputes are heard.

## Then

- A lawyer's review of both drafts (recommended, not done).
- Link both pages from sign-up and the site's footer, and remove `LEGAL_DRAFTS` (a code change after the OK).
