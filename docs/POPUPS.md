# Popups (POP-001)

A popup is the small sign-up window a visitor sees on a store's website ("Pick 3 cards, win a discount", "Get 10% off your first order"). GROS keeps a library of popup styles, makes a branded popup for each store from what it already knows about the brand, and gives the owner one line of code to put on the website. Sign-ups come back to GROS.

## What it is

| Screen               | Who            | What it does                                                                                                                                 |
| -------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `/admin/popups`      | Platform admin | The **Popup library**: upload a popup's HTML and CSS, check it, map its colours and texts to brand slots, save versions, publish.            |
| `/popups`            | Brand owner    | **Popups**: pick a published style, get a popup made from the brand kit, edit it, publish it, copy the install line, see views and sign-ups. |
| The storefront embed | Visitors       | One `<script>` tag on the store's website shows the published popup inside a sandboxed frame and sends sign-ups to GROS.                     |

Code: `features/popups/` (compiler, renderer, runtime, loader, storefront answers, actions, reads), `app/(admin)/admin/popups`, `app/(gros)/popups`, `app/api/popups/v1/**`, migration `supabase/migrations/20260914090137_popup_library.sql`, tests `supabase/tests/popup_library.test.sql` and `features/popups/*.test.ts`.

## How to add a template (admin)

The page is three numbered steps on one screen: **1 Paste the design**, **2 Check**, **3 Save and publish**.

1. Open `/admin/popups` → **New template**. Step 1 asks for a title; category, description, tags and a cover picture sit under **More details** (all optional).
2. Paste the HTML and the CSS side by side, or upload an `.html` and a `.css` file. The source is kept exactly as uploaded, beside the compiled version. Click **Check and preview**.
3. Step 2 says "Looks good" or "N things to fix", lists errors first (errors block saving), then what GROS changed, then notes. Under it: the sandboxed preview (Desktop / Mobile, **Try it as a visitor**) and the **What the brand can change** table.
4. **Mapping**: in that table, say which colour literal is the brand's primary, background, text and so on, and which class names show the heading, body text, button label, offer value, etc. Class names that keep their own text are folded behind one link. `data-gros-slot="heading"` on an element maps it inline. **Apply the mapping** re-checks and re-renders the preview.
5. Step 3: **Save** makes a new version (an optional "What changed" note goes with it). Versions are immutable: a change is always a new version, never an edit of an old one.
6. **Publish version N** in the Saved versions list. Brand owners now see the style in their gallery. Unpublish hides it from the gallery; brand popups already made from it keep working.

### Try it as a visitor

The template editor's Preview card has **Try it as a visitor**: the same sandboxed frame with a checklist beside it (Popup opened, Game played or Sign-up form shown, Sign-up sent, Success shown, Closed) and a selector for the simulated sign-up answer (received, duplicate, server error). It runs no network call: the page answers the frame with the exact message the storefront API would send, so the admin can watch the whole flow, including the error wording, before publishing.

A brand popup remembers the exact template version it was made from. It keeps that version until the owner clicks **Upgrade** on their own popup, checks the preview and publishes again.

## How a brand owner makes a popup

The owner page (`/popups`) shows two things: **Your popups** (each with its live picture, name, one state word and three numbers: views, sign-ups, rate) and **Styles** (every published style, already drawn in the brand's colours, with one **Use** button).

1. **Use** a style. GROS makes the popup from the brand kit without any AI call: brand-kit colours (with a readable text colour chosen by contrast), the website's fonts, the logo, a product or lifestyle photo, the brand name, the best **approved discount code** (active, not expired, within the owner's max discount and margin floor) and, where the style asks questions, three suggested questions. Klaviyo lists are read live (one `GET /api/lists`) when the workspace is connected live, otherwise from sample data.
2. The editor opens: the preview large on the left, a short column on the right (name, offer, headline, intro text, questions, Klaviyo list, when it shows) and an **Advanced** fold for the rest (websites, privacy link, consent wording, SMS, teaser, colours, fonts, pictures). Edits show in the preview at once.
3. **Save** keeps a draft revision. **Live** is a switch in the top bar: on publishes the popup and pushes it into the brand's Klaviyo account as a sign-up form (next section); off unpublishes the form there. Nothing has to be done in Klaviyo and nothing is installed on the store.
4. The numbers under the top bar (views, sign-ups, rate) come from Klaviyo's form report for the last 30 days once the form is live there, else from GROS's own counts.

### Questions: first-party data before the sign-up

Any style can ask up to four one-tap questions before the sign-up (the way quiz-style popup apps such as Alia do it; GROS's own version, no copied branding). The owner's **Questions** card has _Use the suggested questions_ (three brand-named starters: who they shop for, what they want to hear about, how they found the brand) or _Write my own question_; each question has 2 to 6 answers. The seeded **Ask first** style (category Questions, goal chip "Questions") starts with the suggested questions already filled in; other styles start without questions.

What the visitor sees: the headline and intro, a progress bar, one question at a time with big answer buttons, Back, then the sign-up, then the success screen with the code. One tap moves on; nothing is sent until the sign-up. A question without words or with fewer than two answers is left out when saving.

What happens with the answers: the storefront keeps only answers to the popup's own published questions, each with one of its own options (`keptAnswers` and the `record_popup_signup` command both check). They are stored on the sign-up and, when Klaviyo is unlocked, sent in the same subscribe job as **profile properties named after the question** (for example `Who are you shopping for today?` = `A gift`), which is the shape Klaviyo segments and flows read. The owner's Results card shows counts per answer; staff see counts but no email addresses.

Publishing is refused, with the reason in plain words, when:

- the style shows a discount on its cards or reward line and no approved offer is chosen, or the chosen code is no longer active or is above the max discount;
- no website address is allowed;
- no Klaviyo list is chosen;
- there is no privacy policy link;
- the consent text is empty.

Pause stops the popup on the website at once; Resume or Publish brings it back. Duplicate copies a popup as a new draft.

## How it reaches the website: a Klaviyo form

Asked by the owner on 7 Dec 2026 ("push the popup on Klaviyo, turn it live from here"). Every Klaviyo store already runs Klaviyo's onsite script, which shows the account's live sign-up forms, so a popup pushed there needs no install code.

- `features/popups/klaviyo-form.ts` turns the published popup into Klaviyo's form definition (Forms API, revision 2026-10-15). In Klaviyo's form list it is named **GROS popup · <popup name>** (owner's wording, 8 Dec 2026). It holds: the designer's layout as a **custom HTML block** (byte for byte, minus what Klaviyo forbids there: scripts, `<style>`, inputs, SVG, `data-*` attributes), the designer's CSS as the form's **custom CSS** with the brand's colours set as the CSS variables the compiler put in, Klaviyo's own blocks for the email field, the phone field and SMS consent, the buttons, one **radio-button block per question** (saved as a profile property named after the question), the reward code as a **coupon block** on the success step, the display rules as **triggers** (delay, device, page patterns, days closed) and the teaser.
- `features/popups/klaviyo-forms.ts` creates the form (`POST /api/forms`, always a draft), replaces it on later publishes (`PATCH /api/forms/{id}`), and publishes or unpublishes it (`POST /api/form-publish-jobs`, `POST /api/form-unpublish-jobs`). The outcome is recorded on the popup (`klaviyo_form_id`, `klaviyo_state`: live, off, held or failed, and a one-line note) so the page says the truth: **Live** (Klaviyo shows it), **Waiting** (published in GROS, not in Klaviyo yet: the write lock is on, Klaviyo is in sample mode or not connected live, or Klaviyo did not answer) or the reason it failed (key, missing Forms write permission, refused definition).
- The write lock applies (`docs/KLAVIYO_WRITE_LOCK.md`): until `KLAVIYO_WRITE_LOCK=unlocked` is set on the server, publishing records **Waiting** and sends nothing. The key needs the **Forms** write permission.
- Klaviyo forms run no JavaScript, so a card-reveal style shows its cards as designed but the pick-and-reveal does not animate there; the visitor gets the reward after signing up, and the owner is told so when publishing. Klaviyo's own spin-to-win and scratch-card blocks are an alternative for games.

The GROS-hosted embed (`/api/popups/v1/embed`, the sandboxed frame with the hash-pinned runtime) still exists and powers every preview; it can also be installed by hand as before, which is the only way to run a JavaScript game on a store.

## Testing locally with a test storefront

1. Start the app (`node scripts/local-dev.mjs`, fake providers, `http://127.0.0.1:3100`).
2. On the popup, add the allowed website `http://localhost:<port>` (only `localhost` and `127.0.0.1` may use `http://`), publish it, and copy the install line.
3. Make a plain HTML page with that line in it, serve it from that port (for example `python3 -m http.server <port>` in the folder), and open it in a browser.
4. The popup appears after the delay. Sign up with a test address: the popup says GROS received it, and the popup's page in GROS counts the view and the sign-up. Dismiss it: the teaser appears and the popup stays closed for the dismiss days (clear the site's local storage to reset).

A real-browser walkthrough of exactly this was done for POP-001's handoff (see the ledger).

## Security model

- **Sandboxed frame.** The popup runs in an `<iframe sandbox="allow-scripts">` without `allow-same-origin`, so it has no origin: no cookies, no storage, no access to the store page. `allow=""` and `referrerpolicy="no-referrer"`.
- **CSP in the frame.** The frame document carries its own Content-Security-Policy: the only script allowed is GROS's reviewed runtime, pinned by its SHA-256 hash (`runtimeHash` in `features/popups/render.ts`, kept equal by `runtime.test.ts`); pictures and fonts over `https:` only; `form-action 'none'`, `connect-src 'none'`, `frame-src 'none'`, `base-uri 'none'`.
- **No uploaded JavaScript.** The compiler refuses `<script>`, event handlers (`onclick`…), `<form>`, `<iframe>`, `javascript:` links, `@import`, `expression()` and the like. Unknown markup is dropped with a warning. Markup is written out from an allow-list, never copied from the input.
- **CSS is scoped.** Every selector is prefixed with `.gros-root`; `:root`, `html` and `body` are rewritten to the popup root; `:target` becomes the `.gros-on` class the runtime sets; ids are prefixed `t-` so they cannot collide with the shell.
- **postMessage contract.** Frame → page: `{ gros: 'popup', v: 1, type: ready | step | close | privacy | submit }`. Page → frame: `{ gros: 'popup', v: 1, type: result | open }`. The page accepts messages only from its own frame; the frame only from its parent.
- **Origin validation.** `GET /config`, `POST /events` and `POST /signup` check the browser's `Origin` against the published allowed websites and answer with CORS for that origin only, no credentials. The storefront reads go through service-only database commands that return the published payload only.
- **No Klaviyo key in the browser.** The embed and the frame never see a key, the list id or the discount code (the code is shown only to a visitor who signed up).
- **Rate limit.** At most 5 sign-ups per connection per popup in 10 minutes (`PT429`). One sign-up per submission id and per email address.
- **Hashed storage.** The email is kept once for the sign-up and hashed (SHA-256) for dedupe; the IP is stored only as a daily salted hash, never in clear. Consent text is stored with the sign-up as the visitor saw it.
- **Counts.** Views are one per visitor per day; events from previews never count.

## Known limitations and honest integration notes

a. **Sign-ups reach Klaviyo only once the owner releases the write lock.** The owner decided (7 Dec 2026) that popup sign-ups, and only those, may be written to the brand's Klaviyo list. The code sends Klaviyo's subscribe job (`/api/profile-subscription-bulk-create-jobs`, the one write the client allows beyond drafts) with the consent the visitor gave, using the brand's own stored key. It runs only when the server has `KLAVIYO_WRITE_LOCK=unlocked` ([KLAVIYO_WRITE_LOCK.md](KLAVIYO_WRITE_LOCK.md)) and the workspace is connected live with a key that has the Lists, Profiles and Subscriptions write permissions. Until then every sign-up is stored with state `held` and a plain reason. A sign-up Klaviyo refuses is stored as `failed` with the reason (never the key); a phone number Klaviyo refuses is dropped and the email is sent again on its own. The popup tells the visitor "check your inbox" only when Klaviyo accepted the request for a double opt-in list; otherwise it says GROS received the sign-up and shows the code. Sending happens once, at sign-up time: there is no retry job yet for `failed` sign-ups.
b. **Klaviyo lists** come from sample data in fake mode. In live mode GROS reads them with one `GET /api/lists` (needs the Lists read scope on the key) on each editor load; if the key lacks the scope, Klaviyo asks to wait or does not answer, the editor shows the reason in plain words and the owner types the list id by hand.
c. **Strict storefront CSP.** A store whose own Content-Security-Policy forbids `srcdoc` frames or inline scripts in them may block the popup. The loader removes the frame after 5 seconds and logs a hint in the browser console ("allow the GROS popup frame").
d. **Brand fonts in previews.** The app's own CSP has `font-src 'self' data:`, so previews inside GROS fall back to system fonts. The live storefront frame loads the brand's `https` fonts.
e. **Private brand assets.** Logo and photo URLs must be `https` and reachable by any visitor; a private Storage URL will not load on the store.
f. **No uploaded JavaScript** in v1 (a popup with a `<script>` is refused with the reason). Questions are GROS's own reviewed step, not template code. The only interaction is the reviewed "reveal" game (links pointing at elements inside the layout) plus the sign-up and success steps.
g. **Counts** are from deduplicated events; demo and preview frames never count.
h. **Generated database types were not regenerated** (no Docker in the build session): `features/popups/data.ts` reaches the new tables through a local untyped cast `untyped(db)`. Run `pnpm supabase:types`, then `pnpm format`, after the migration is merged, and replace the cast.
i. **pgTAP tests** (`supabase/tests/popup_library.test.sql`, 112 checks; `popup_questions.test.sql`, 14 checks) run in CI's Database workflow; in the build session they ran against a plain Postgres 16 with a stub auth schema.
j. **Migration numbers.** `20260914090137_popup_library.sql`, `20260914090138_popup_questions.sql` and `20260914090139_popup_klaviyo_forms.sql` follow main's newest (`090136`). If main gains another migration before this merges, rename them again to the next free numbers and re-run `test:db` (D24).
l. **Klaviyo forms were not tried against a real Klaviyo account** (fake providers here): the definition follows the published Create Form schema and is covered by `klaviyo-form.test.ts`, but the first real publish may surface a field Klaviyo rejects; the popup then says **failed** with Klaviyo's code and nothing else changes. Klaviyo's form report (`/api/form-values-reports`) is read for the last 30 days only.
k. **Answers and Klaviyo.** Answers travel only with the sign-up (one request), so a visitor who answers and never signs up leaves nothing behind. Property names are the question text as written; renaming a question later makes a new property in Klaviyo. No "poll answered" events are sent.

## POP-002 — Admin design to brand draft

Admin uploads or pastes HTML/CSS, checks the original and brand preview, then chooses **Add to popup library**. Save and library publication share a transaction; **Save the template** still keeps a draft. Library cards show the uploaded reference, before any workspace branding. The bundled fragment-only game/question styles use the neutral admin preview shell. **Use for my brand** reads only the selected published template and creates a separate editable draft. Both the displayed and generated template versions are checked; an admin change asks the owner to refresh rather than silently switching designs.

New uploads automatically map common headline/body classes, the first heading/intro paragraph, images, and inline/separate CSS palette colors. Admins can adjust the mapping before publication. Source HTML/CSS is retained. The existing reviewed interaction and sanitizer boundaries still apply. Uploaded scripts and custom forms are unsupported and are reported during Check.

Generated drafts use current workspace colors, logo, website fonts and photos, approved offers, website design tokens, and live Brand book token corrections. Known design rules are snapshotted in content and survive reload, reset, rendering and Klaviyo export. Unknown design tokens do not overwrite a selected layout with defaults. This uses saved brand data; the separately tracked PDF guideline reader is still required to extract rules from uploaded PDFs. No paid generation call is made by this path.

Migration: `20260914090141_popup_brand_workflow.sql` adds atomic save/publication and version-bound draft creation, with existing operator/editor checks. No existing popup is made live by a library action.

## POP-VISIT-301: words for each visitor

Every popup has a version for a visitor who came back, one who bought before and one about to leave: the same popup and offer with another headline (`features/popups/visitors.ts`). The owner previews and changes them on the line above the preview, or turns them off from the … menu. The published payload carries them as `versions`; the embed asks for one with `?group=` once a visitor fits. A group with its own offer in the offer plan keeps that offer (`groups`).

Who is who: **came back** is an earlier visit in the same browser (another session, over 30 minutes after the first); **bought before** is signed in to the store; **about to leave** is the mouse leaving the page on a computer. Known subscribers still never see the popup.

## POP-VISIT-302: who sees the popup

`display.hideFrom` leaves visitors out (`features/popups/audience.ts`). The embed judges each visitor when the popup would open: a customer who is signed in, someone who came back, else new. A visitor who is left out never sees the popup or its teaser, also not on leaving, and is not counted in a test. At least one kind of visitor always stays. `leaving` in that list is a moment, not a visitor: the popup then no longer opens because someone closes the page (computers only, and only without the owner's own delay).

## POP-SPLIT-001: the split layout

A template whose schema says `"layout": "split"` is drawn by `features/popups/split.ts`: a photo beside one solid colour on a computer, one solid block on a phone, and one thing per page. `popupSteps` (`features/popups/steps.ts`) lists the pages: `hook`, or `game` and `won`, or `ask`; then `signup`, `phone`, `success`. The template brings only its game and its words (`schema.copy`).

The email is saved before the phone page opens. The phone page sends the same submission again with the number; `add_popup_signup_phone` adds it to that sign-up only. Pressing the button is the consent to texts, so the full wording always stands beside it and is kept with the sign-up.

## POP-LIB-050: the library

`features/popups/samples/library.ts` holds the popups kept from the owner's 100 concepts; the migration's seed equals it. A style may ask the runtime for more than a tap (`play`), give its movement time (`playMs`), draw its answers another way (`look`), keep the offer secret until the email is in (`mystery`) and bring its own `questions`. Pictures are masks in `library-icons.ts`, painted in the brand's accent.

A game never says that a pick or a skill changes the reward: every choice gives the store's one offer.

## POP-WALK-001: see the steps

`SeeSteps` (`features/popups/walk-steps.tsx`) is the one button that walks a popup's pages. Give it the name, the preview document (whole or slim) and the code its last page shows. The pages come from the document itself, so it needs no template. The window is drawn on the page's body with its own `grosRoot`, outside the card or row it was opened from.
