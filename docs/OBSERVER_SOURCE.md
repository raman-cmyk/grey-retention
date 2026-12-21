# Human-curated Observer source

The Observer Sheet is authoritative for human email ratings. In selected-source mode GROS reads only effective exact **Exemplary** approvals with a named reviewer. Good, explicitly unreviewed, duplicate-ID, malformed, identified confirmation and transactional rows are excluded. Models do not decide admission.

## Brand ratings decide (GROS-INS-003)

Owner decision, 4 December 2026: **brands are rated, not emails.** With the Brand ratings tab present, a brand's named human rating alone decides: every collected newsletter email of a brand rated Exemplary (with a reviewer) is admitted, whatever its own Email review rating says, and no email of a brand rated anything else, or not rated, is admitted, even one rated Exemplary on its own. The Email review tab's M/N cells no longer decide anything in this mode. The platform team can still take one email out of every store's Inspiration with **Remove** on Admin → Inbox (see below).

The earlier rule (owner decision, 27 November 2026, superseded): a named human brand rating applied to existing and future collected newsletter emails, unless an individual email had a nonblank rating. The new Brand ratings tab uses schema `observer-brand-review-v1`, with header row 6 and records from row 7: A Brand ID, B Domain, C Brand rating, D Reviewer, E Review notes, F Collected emails, G Open brand emails, H Data issue, I Schema version. C:E are human-owned. Observer appends stable brand identities without overwriting these cells.

The server joins by both immutable Brand ID and exact domain, rejects duplicate IDs/domains and malformed schemas, and independently computes effective approval: an email takes its brand's rating and reviewer, and an email whose brand row is missing, duplicated or names another domain is not admitted. Missing brand tabs preserve the earlier explicit-email mode (each email's own Exemplary with its reviewer); a present but unreadable/malformed source fails closed. Source values are read fresh before/after Gmail retrieval and on display/reuse. Only grid bounds are reused per source instance to reduce API requests; email and brand values are batched and never cached across source reads.

Downgrading/deleting a brand approval withdraws all its emails. Identified confirmation/transactional rows are excluded in either mode. Unclassified does not establish message type or quality; approving a brand delegates admission of otherwise eligible unclassified newsletter records. It is not a conversion-performance verdict.

Observer v1.5.0 exports and repairs derived Effective rating, Rating source, Effective reviewer and Review issue in Email review W:Z and uses them for the Sheet's derived queue. Original A:V schema headers remain compatible. The server uses original inputs, never these formulas. Dropdowns and body formatting are restored after atomic appends, avoiding inherited header styling and missing validation. Existing invalid inputs are preserved and flagged, not silently mapped to ratings.

## Enable after review and deployment

1. Deploy the Observer release that populates the Sheet's **Email review** tab. The schema marker is `observer-email-review-v1`. Human inputs are M:Q; GROS uses M (rating) and N (reviewer) and independently validates source identity. Do not put credentials or original email HTML in the workbook.
2. Apply this PR's additive curated-follow migration, renumbered to the next available migration at merge per D24. It keeps owner authority, the ten-followed-brand cap, subscription revisions and RLS. A real brand must already have an original admitted by the Observer worker before it can be followed.
3. In the existing GROS server deployment, keep the existing `INBOX_IMAP_USER` and `INBOX_IMAP_APP_PASSWORD` configuration. The selected-source transport uses that Gmail directly with read-only mailbox locks and PEEK fetches; it does not require another receiving inbox or a Gmail OAuth flow.
4. Add these private server variables through the hosting provider's secret editor: `OBSERVER_SPREADSHEET_ID` (the existing workbook ID), `OBSERVER_SHEETS_SERVICE_ACCOUNT` (the service-account JSON for that workbook), and `OBSERVER_SOURCE=sheet`. No `NEXT_PUBLIC_` variable is used. The service account needs access to the specific Sheet; the reader requests the Sheets read-only scope. Never paste keys in chat or commit real values. An explicit `INBOX_TRANSPORT=fake` remains sample-only; remove it for the real deployment.
5. Run the existing scheduled inbox job. GROS selects older or newer approved messages by exact Gmail message ID or exact Message-ID across All Mail, Spam and Trash. It verifies original recipient and sender before the existing private archive/image/screenshot/tagging pipeline receives MIME. Missing originals are skipped in bounded scans. No subscriptions, sends, mailbox read marks, deletes or account changes are made by this source.
6. On Inspiration, the workspace owner can Follow any real website. A brand Observer already collects is followed at once; any other is recorded as a request that Observer subscribes to (see Brand requests below). Following selects which brands are relevant to that workspace; GROS never subscribes or launches another capture job. The existing followed-brand and hidden-brand rules still apply. The admin inbox holds the full curated intake; client libraries show their followed brands and, under Your niche, the Exemplary emails of brands of their industry.

The selection database stays in the Sheet. Existing GROS database rows, private assets and labels are derived processing records. A changed selection resets the selected-set cursor, with original-message deduplication preventing duplicate records. Source fields and ratings are never written back by GROS.

## Withdrawal and outages

Changing Exemplary to Good/unreviewed, deleting a row or introducing a duplicate ID removes eligibility on the next source read. Inspiration/library reads, the Use this design page, studio reference reads and library-copy authorization recheck current selection. Provider outages fail closed for real Observer-sourced references; previously archived originals are retained. Unrelated private uploads and explicit synthetic examples are unaffected. Already-generated client work is not retroactively deleted.

Do not turn the mode back off as an outage workaround: legacy inbox behavior is intentionally retained only for an explicit pre-activation rollout, not as a selected-mode fallback. Keep the flag on and fix the reported source configuration or provider problem.

## Acceptance before live use

- Human rates one neutral test email Exemplary and enters their name. It is imported once, assigned to the intended brand and appears for a workspace following that brand.
- An old Gmail message rated later is imported, even though its arrival UID is behind the old inbox cursor.
- Good/unreviewed messages are neither downloaded into the processing pipeline nor shown as Observer references.
- Downgrade the selected email: it disappears from the next library/use read without deleting its private original.
- Verify no live unsubscribe/preference/tracking links work in the existing sanitized previews and that screenshots/images remain private.
- Missing credentials or an inaccessible Sheet gives a source error; it must not start scanning the whole mailbox.

No live secret, deployment, mailbox or paid AI setting is changed by this PR. Automated tests use fictional brands, generated signing keys and fake Gmail/Sheets adapters. Local database execution requires Docker; run the Supabase reset/database suite in CI before merge if Docker is unavailable locally. Live Gmail and full browser acceptance are activation checks, not established by mocks.

## Brand requests, niches and filters (GROS-INS-002)

In this section, as everywhere in GROS, _Exemplary_ means effectively Exemplary as defined above: its brand's named rating (Brand ratings decide), or, in a workbook without the Brand ratings tab, the email's own. Requests, Your niche and the filters admit nothing else; every list, Use this design and reference read goes through the same recheck.

A workspace owner may follow a real brand Grey Observer does not collect yet. GROS records it as a **request** (the brand shows "Requested: we are subscribing to its emails") instead of refusing it. Only a real store (its brand profile is not a sample) can ask; at most 10 new requests per workspace in 24 hours. A real brand that holds any email which did not come through Observer's human rating (the earlier inbox) can never be followed, because following lets a workspace read a brand's stored emails. Observer stays the only system that subscribes; its requests never raise the admin's "still not subscribed after 7 days" task.

1. Each scheduled sweep (only with `OBSERVER_SOURCE=sheet`, never against a local database, at most 8 seconds) first reads the Brands tab, then appends every pending request that still has a follower to the Observer Sheet's **GROS requests** tab (created by GROS, header first, when it is missing or empty): `Domain`, `Requested at UTC`, `Workspaces`, `Schema version` = `gros-brand-requests-v1`. A row is written RAW and never edited or removed by GROS; a website gets another row only when it is asked for again after its listed row. With no pending request, Google is not called. The sweep's answer shows `requests` with counts only.
2. Observer (v1.6.0 and later) reads the tab, subscribes to each new domain it does not already collect, and lists the brand in its Brands tab as usual. Observer may add its own columns to the right of column D; it must not change columns A–D. Two sweeps running at the same moment can list a website twice: Observer treats repeated rows for one website as one request.
3. When the Brands tab shows the brand's `Signup status` as `Verified`, GROS marks the request **Subscribed** ("waiting for an email our team rates Exemplary"). Its first email a person rates Exemplary makes it **Live**, exactly as above.

**Owner setup (once):** in the Observer Sheet, Share → change `gros-observer-reader@grey-observer.iam.gserviceaccount.com` from Viewer to **Editor**. Then protect every other tab so this account can edit only GROS requests: Data → Protect sheets and ranges → Sheet → choose each existing tab (Brands, Email review, GROS queue, Capture, Email results, Findings, Design review, Tag rules, Controls) → Restrict who can edit → only you and `grey-observer-sheet@grey-observer.iam.gserviceaccount.com`. GROS's reader of human ratings still asks Google for read-only access; only the request writer asks for edit access. Without Editor access, requests stay Requested and the sweep reports `observer_requests_unavailable`; nothing else changes.

**Niches.** In Admin → Inbox → Brand directory, choose each brand's niche from the fixed industry list and press Save niche. A chosen niche decides the brand's industry (it outranks the labels of its emails). A store's **Your niche** list shows the Exemplary emails of brands of its own industry that it does not follow and has not hidden; the store's industry comes from onboarding. Real brands appear there only with `OBSERVER_SOURCE=sheet`.

**Filters.** Inspiration lists **Your competitors** (brands followed) or **Your niche**, **All / Design / Text**, and **All brands** or one brand, kept in the page address (`?source=niche&show=design&brand=brand.com`). Design or Text is the existing rule: an email whose images carry it (60 words or fewer per image) is Design; one without images, or mostly words, is Text. Use this design works on emails of followed brands; a niche email offers Follow first.

## Best picks, Design or Text, Remove and the admin tools (GROS-INS-003)

Owner request of 4 December 2026: clicking Inspiration opens the competitor page, with requests, the emails of the store's niche, the store's own followed brands and **GROS best picks**.

**Inspiration.** "Whose emails" has three choices: **Your competitors**, **Your niche** and **GROS best picks** (`?source=picks`). The emails show as a grid of large screenshots (or the start of the words, when there is no picture), 24 at first; **Show more** adds 24 at a time, up to 240 (`?shown=48`). Your niche now shows up to 20 emails per brand.

**GROS best picks** are chosen by hand by the platform team (owner decision: "your team chooses"), each with one sentence on why, shown to every store under the email. A store sees a pick only if it is of the store's kind (real or sample), not of a brand it hid, not removed, and (for a real brand) only with `OBSERVER_SOURCE=sheet` and while Observer's people rate the brand Exemplary. Brands of the store's niche or that it follows come first, then the newest picks. A pick of a brand the store does not follow offers Follow; Use this design comes after following.

**Admin → Inbox** adds:

- **Collector inbox**: which inbox the sweep reads (the Gmail address, never its app password, which stays in Vercel as `INBOX_IMAP_USER` and `INBOX_IMAP_APP_PASSWORD`; owner decision), whether the Observer Sheet decides, the last read and its error or pause, and **Sync now** (the scheduled sweep's inbox step, now; the same lease stops two reads overlapping; at most 18 seconds).
- **Brands stores asked for**: every real brand a store follows or asked for, requests first, with which stores and since when, and how many emails Observer's people approved.
- **Latest competitor emails** (30): correct **Design or Text** (or put the rule back), **Make best pick** with its reason, **Unpick**, and **Remove from Inspiration** / **Restore**. A removed email disappears from every store's Inspiration, Your niche and best picks, from Use this design, the GROS chat's reference choices, the build's reference and library-copy reads, rendering sources and plan guidance; it stays stored (sections, blueprints and library blocks point at it) and loses its best pick. The database holds the same rule (migration `090114`): a member cannot read a removed email or its screenshot, Create email and the older reference commands (render, first draft, GROS chat) refuse it, and a shared library block whose only emails are removed is no longer offered. Deleting an email (the inbox's Not a brand) drops its pick.
- **GROS best picks**: every pick with its reason, and Unpick.
- **Senders**: every sender domain the inbox has seen ("mailed-by"), its emails, those waiting for a brand (Assign), and the brands its emails went to.

Every one of these is a platform admin's only: the page checks the admin session, and each database command checks again (`42501` otherwise). Members cannot read best picks directly; stores get them from the server.

## Manual collector inbox (INB-MANUAL)

Owner request, 21 December 2026: the team now signs up to brands by hand with one shared address (`Manual signup` tab of the Observer Sheet), not with Observer's `+greyobserver-` aliases. Those emails must reach GROS the same way.

- GROS can read a **second Gmail inbox**. Set `INBOX_MANUAL_IMAP_USER` (the plain Gmail address) and `INBOX_MANUAL_IMAP_APP_PASSWORD` (a 16-letter Google app password of that account) in Vercel. Both or neither; a malformed value shows its reason on Admin → Inbox and stops the sweep, as for the main inbox.
- A row in **Email review** whose Audit alias is exactly that address is admitted like an aliased row and read from that inbox (All Mail, Spam, Trash; read-only, never marked read). Every other rule is unchanged: Brand ratings decide, identified confirmations are excluded, the recipient, sender and Message-ID of the original are checked before import.
- The manual inbox is contacted only when at least one selected row belongs to it.
- Rows for manual signups are written by the Sheet's sync script (Apps Script in the manual inbox's account): it lists new emails in **Manual inbox**, and for brands with a Brand fit it keeps one **Brand ratings** row (`manual-` Brand ID; Exemplary emails → Exemplary, Decent emails → Good, Should outreach → Needs improvement) and one **Email review** row per email (`manual-` Email ID, Audit alias = the manual inbox, schema `observer-email-review-v1`). GROS still writes nothing to these tabs.
