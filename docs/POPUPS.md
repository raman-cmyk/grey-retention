# Popups (POP-001)

A popup is the small sign-up window a visitor sees on a store's website ("Pick 3 cards, win a discount", "Get 10% off your first order"). GROS keeps a library of popup styles, makes a branded popup for each store from what it already knows about the brand, and gives the owner one line of code to put on the website. Sign-ups come back to GROS.

## What it is

| Screen               | Who            | What it does                                                                                                                                 |
| -------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `/admin/popups`      | Platform admin | The **Popup library**: upload a popup's HTML and CSS, check it, map its colours and texts to brand slots, save versions, publish.            |
| `/popups`            | Brand owner    | **Popups**: pick a published style, get a popup made from the brand kit, edit it, publish it, copy the install line, see views and sign-ups. |
| The storefront embed | Visitors       | One `<script>` tag on the store's website shows the published popup inside a sandboxed frame and sends sign-ups to GROS.                     |

Code: `features/popups/` (compiler, renderer, runtime, loader, storefront answers, actions, reads), `app/(admin)/admin/popups`, `app/(gros)/popups`, `app/api/popups/v1/**`, migration `supabase/migrations/20260914090125_popup_library.sql`, tests `supabase/tests/popup_library.test.sql` and `features/popups/*.test.ts`.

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

Every owner screen shows the same three steps at the top: **Pick a style · Make it yours · Go live**.

1. Open `/popups`. "Your popups" lists the popups already made (state, style, views, sign-ups). Below it, **Pick a style**: chips filter the styles by goal (All, Welcome offer, Game, Questions, Newsletter, Exit intent, with counts); every style card shows a live thumbnail already in the brand's colours, one line on what it does and what it needs ("Needs: Logo, A photo…"). **Preview** opens the full preview in place; **Use this style** makes the draft.
2. GROS fills the popup from the brand kit without any AI call: brand-kit colours (with a readable text colour chosen by contrast), the website's fonts, the logo, a product or lifestyle photo, the brand name, and the **approved discount codes** (active, not expired, within the owner's max discount and margin floor). Klaviyo lists are read live (one `GET /api/lists`, Lists read scope) when the workspace is connected live, otherwise from sample data; when they cannot be read the editor says why and the owner types the list id. Every value shows a small caption saying where it came from, and what is missing says where to fix it (Brand page, Offers, Connections).
3. The editor is one action bar (state in words, Reset to brand style, Duplicate, Archive, Pause/Resume, Publish, Save) and two columns: the controls on the left in the order they matter (Popup name, "Before it can go live", Offer, Questions, Words, Look, Sign-ups, When it shows, Websites, Install, Results; Words, Look and When it shows are folded until opened) and the preview on the right, which re-renders as you type.
4. **Offer chooser**: one card per approved code (percent, code, end date) plus "No discount"; the caption says the owner's max discount and that codes above it are not offered. GROS never invents a code; the server re-derives code and percent on save. With no approved code the chooser explains why and links to Settings.
5. **Save** keeps a draft revision. The website never sees a draft.
6. **Publish** writes the published payload. Only that payload reaches the storefront. The Install card then gives the one `<script>` line, three steps for Shopify, and **Check my site**.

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

## Installing on a store

The owner copies this line from the popup's page and pastes it into the store theme, just before `</body>` (Shopify: Online Store → Themes → Edit code → `theme.liquid`):

```html
<script
  async
  src="https://<app>/api/popups/v1/embed"
  data-gros-popup="gp_…"
></script>
```

- **Allowed websites.** The popup answers only requests whose browser `Origin` is one of the websites the owner listed (for example `https://www.example.com`). Any other site gets "Not found". `https://` only, exactly the origin, no path.
- **Published is not installed.** Publishing makes the popup available; it shows nothing until the line is on the website. The popup's page says **Live: last seen on <website>** once an allowed website has loaded it ("seen on" status); until then it says published, not installed. **Check my site** re-reads that status on demand ("Seen on https://… at …" or "Not seen yet. Open your website in a new tab, wait for the popup, then click again"). GROS never fetches the store itself.
- **Display rules** (defaults in brackets): delay in seconds before it opens (5); pages to include or exclude as path patterns with `*` (excluded: `/checkout*`, `/cart*`); devices: all, desktop or mobile (all); days it stays closed after a dismissal (7) and after a sign-up (365); a small **teaser** button in the corner after a dismissal (on). Shown once per browser session.
- Several popups can share a page; each keeps its own state under its own id.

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
j. **Migration numbers.** `20260914090125_popup_library.sql` and `20260914090126_popup_questions.sql` are provisional. Right before merging, rename it to the next number after the newest on `main` and re-run `test:db` (D24).
k. **Answers and Klaviyo.** Answers travel only with the sign-up (one request), so a visitor who answers and never signs up leaves nothing behind. Property names are the question text as written; renaming a question later makes a new property in Klaviyo. No "poll answered" events are sent.
