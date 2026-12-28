# Klaviyo write lock (KLV-LOCK-001)

The app can never change anything in a Klaviyo account while the write lock is on. The lock is **on by default**, and the code enforces it: no prompt, agent, GROS answer, job, page or database setting can turn it off.

## The rule

**Only a separate, later, explicit instruction from the owner (Raman) may unlock it.** Connecting a full-access Klaviyo key is **not** that instruction. A key with every permission still cannot write while the lock is on.

## What is locked

While locked, the app sends Klaviyo only two kinds of requests:

1. A `GET` (a read) to `https://a.klaviyo.com`, including the next page of a list Klaviyo itself links to.
2. A `POST` of one of these read-only report questions, at exactly this address:

| Address                        | What it reads                       | Used by                                                                                         |
| ------------------------------ | ----------------------------------- | ----------------------------------------------------------------------------------------------- |
| `/api/campaign-values-reports` | A campaign's opens, clicks, orders  | `lib/providers/klaviyo/history.ts` (ONB-103), `lib/providers/klaviyo/results.ts` (LRN-001)      |
| `/api/flow-values-reports`     | A flow's numbers                    | `lib/providers/klaviyo/history.ts` (ONB-103), `lib/providers/klaviyo/flow-totals.ts` (FLOW-106) |
| `/api/metric-aggregates`       | A metric's counts (link clicks)     | `lib/providers/klaviyo/results.ts` (LRN-001)                                                    |
| `/api/form-values-reports`     | A sign-up form's views and sign-ups | `features/popups/form-stats.ts` (POP-001)                                                       |

Klaviyo's API (revision 2026-10-15, the one the client speaks) documents each of these as a report query that only reads. The list is exact names, never a prefix or a pattern: a name such as `segment-…` could also cover a change.

Everything else is refused with the error `write_locked`, **before any network call**:

- every `PATCH`, `PUT` and `DELETE`;
- every other `POST` (templates, campaigns, campaign messages, images, segments, lists, profiles, send jobs, …);
- every other method (`HEAD`, `OPTIONS`, a lowercase `post`, …);
- any other address: another host or port, `http://`, a user name in the address, a query on a report (`?x=1`), a trailing slash, other letters' case, percent-encoding (`%2f`, `%2d`, `%63`), `.`, `..` or `//` in the path. A report's address must be exactly `https://a.klaviyo.com` followed by one of the three paths above.

A push of a draft ("Create email" with `KLAVIYO_DRAFT_PUSH=live`) stops before it even reads the workspace's key, and the email's build fails as refused (it is not tried again).

## How it is enforced (twice)

1. **In the client** (`lib/providers/klaviyo/client.ts`): every request goes through `send()`, which checks the method and the address it is about to send before calling the transport. `write()` checks it first too, so a write of any kind says `write_locked`.
2. **In the transport** (`fetchTransport`, the only code that reaches the network): it checks the method and address again by itself, so code that holds the transport cannot go round the client. It also never sends anything to a host other than `https://a.klaviyo.com`, locked or not (the key goes in the request's header).

The lock is read from the server's environment at every request. Nothing a caller passes (an option, an argument, a setting) can release it.

## What releases it

Only the server environment variable `KLAVIYO_WRITE_LOCK` set to exactly `unlocked`. Missing, empty, spaces around it, `Unlocked`, `true`, `false`, `off`, `0`, `no` or anything else: locked. It is a server-only value (never `NEXT_PUBLIC_…`), listed in `lib/env/server.ts`.

The lock wins over the other switches: `KLAVIYO_MODE=live` (reads from a real account) and `KLAVIYO_DRAFT_PUSH=live` (drafts into Klaviyo) write nothing while it is on. `KLAVIYO_DRAFT_PUSH` stays off.

There is no screen, admin page, database setting, RPC or GROS or agent tool for the lock, and there must never be one.

## What the client writes once it is released

Even unlocked, the client (`lib/providers/klaviyo/client.ts`) sends only these kinds of change, each at exact addresses:

1. **Draft writes** (`isDraftWrite`): a draft campaign, its message, its variations, templates and images. Never a schedule or a send.
2. **The popup subscribe job** (`isPopupSubscribeWrite`): one `POST` to `/api/profile-subscription-bulk-create-jobs`, which adds a visitor who signed up in a GROS popup to the list the owner chose for that popup, with the consent the visitor gave (email always; SMS only with the separate SMS tick and a phone number). The owner decided this on 7 Dec 2026: **popup sign-ups only**. Nothing else about profiles, lists, segments or subscriptions is written by this job (items 4 and 5 below are the only other profile and segment writes), and a sign-up that Klaviyo does not accept is kept in GROS with the reason (`docs/POPUPS.md`).
3. **Popup forms** (`isPopupFormWrite`): the owner's ask of 7 Dec 2026 ("push the popup on Klaviyo, turn it live from here"). Exactly four addresses: `POST /api/forms` (always `status: draft`; `formBodyOk` refuses anything else), `PATCH /api/forms/{id}` (replace one form's definition), `POST /api/form-publish-jobs` and `POST /api/form-unpublish-jobs`. Never a delete, never an A/B test, never any other form endpoint. What is sent is built by `features/popups/klaviyo-form.ts` from the popup the owner published in GROS (`docs/POPUPS.md`).

4. **The savings segment** (`createSavingsSegment`): the owner's request of 14 Dec 2026 (AUD-HOME-002, "it should be auto identified: suppress this segment and it saves X on your invoice"). One `POST /api/segments`, whose body the client builds itself from four Klaviyo metric ids (`savingsSegmentBody` in `lib/providers/klaviyo/savings.ts`): the segment "GROS · Never engages (180 days)", nothing else, and only after a complete read of the account's metrics so every Placed Order source is excluded. Made once per account; later reads find it by its exact name. No caller can pass a name or a definition.
5. **Suppressing that segment** (`suppressSavingsSegment`): same request. One `POST /api/profile-suppression-bulk-create-jobs` naming one segment id and no profiles or emails (`suppressSegmentBody`). Only the Home server action `features/home/suppress-unengaged.ts` calls it, for the workspace owner, after he confirms in GROS, and only for the segment GROS stored, read again in Klaviyo right before: exact name, GROS's own rules (`isSavingsDefinition`), finished counting, and exactly the number of profiles the owner confirmed.

6. **The popup sign-up list** (`createPopupList`): the owner's decision of 15 Dec 2026 (POP-AUTO-101, "the brand owner should only select the desired popup and it should handle the rest"). One `POST /api/lists` whose body the client builds itself (`popupListBody` in `lib/providers/klaviyo/popup-setup.ts`): a list named exactly "Popup sign-ups", nothing else. Made only when the owner clicks Go live on a popup and the store has no newsletter or sign-up list (`mainList` in `features/popups/autosetup.ts`); GROS first looks for the list by that exact name, so a retry never makes a second one. No caller can pass a name.

7. **The popup welcome email, as a draft** (`createWelcomeFlow`, plus a draft template through the existing draft writes): the owner's decision of 15 Dec 2026 (POP-AUTO-102, decision 2). Only when the owner (or an admin) clicks "Make the welcome email" on the popup's Ready screen, for the popup's list and its current code. GROS first reads `GET /api/lists/{id}/flow-triggers`, and on a retry looks for a flow and template it already made under their exact names (`GROS · Popup welcome (<CODE>)`), so nothing is made twice. Then one `POST /api/templates` (a draft write, item 1) and one `POST /api/flows` whose body the client builds itself (`welcomeFlowBody` in `lib/providers/klaviyo/popup-setup.ts`, Klaviyo's Create Flow of revision 2026-10-15): that list as the trigger and one send-email action with `status: draft`, the account's own default sender when `GET /api/accounts` gives one. Klaviyo makes every new flow a draft. One flow per list and code (`claim_popup_welcome_flow` returns a token; only the server records the result with it).
8. **Turning that welcome flow on** (`setWelcomeFlowStatus`): one `PATCH /api/flows/{id}` with `status: live` (Klaviyo's Update Flow Status sets the flow and all its actions), built by the client (`welcomeFlowStatusBody`). Only when the workspace owner clicks Turn on in GROS, and only for the flow GROS made for that list and code. In the same click, and before it, a GROS welcome flow on that list for an earlier code that is live is set back to `status: draft`, so a visitor never gets two codes (if that fails, nothing is turned on); a flow a live popup still sends by email is never switched off by this click. After Go live, GROS's welcome flows the new live popup no longer uses are set back to `status: draft` the same way. GROS never switches a flow live by itself, and never touches the store's own flows.
9. **A journey flow, as a draft** (`createJourneyFlow`, plus its pictures and draft templates through the existing draft writes): the owner's "build it" of 27 Dec 2026 (FLOW-103, step 3 of `docs/FLOW_LEFT_A_CART_PLAN.md`). Only when the workspace owner clicks "Save in Klaviyo as a draft" on a flow GROS built, every email of it is ready, and the owner's switch `JOURNEY_SAVE=on` is set. While the lock is on, the click claims nothing and reads nothing of the store. Released, GROS first reads the store's events (`GET /api/metrics`) and every page of the flows the cart event already starts (`GET /api/metrics/{id}/flow-triggers`): another flow started by that event stops the save, and GROS's own flow under its exact name (`GROS · Left a cart (<first 8 letters of the GROS flow's id>)`) is adopted instead of made again. An answer GROS cannot read in full pauses the save; it is never taken as "there is none". It reads the ten newest Added to Cart events (`GET /api/events`, `page[size]=10`) only to see which product fields this store sends; no event or profile is stored. Then one `POST /api/images` per fixed picture, one `POST /api/templates` per email (both draft writes, item 1) and one `POST /api/flows` whose body the client builds itself (`journeyFlowBody` in `lib/providers/klaviyo/journey-flow.ts`, Klaviyo's Create Flow of revision 2026-10-15): the cart event as the trigger, "has not started checkout or ordered since starting this flow" as the flow filter, re-entry after 30 days, the waits, and send-email actions that are all `status: draft`. Klaviyo makes every new flow a draft. One flow per GROS flow (`claim_journey_flow_save` returns a token; only the server records progress and the result with it). Before the request GROS records that it asked. After an answer that did not come back, or one it cannot read, it looks for the flow under its event and by its exact name (`GET /api/flows?filter=equals(name,…)`), and for a template by its exact name, before it would ask again; until Klaviyo clearly says no, or two minutes pass and the flow is nowhere, the save stays "paused" and the flow cannot be deleted from GROS. Nothing here turns a flow on; `/api/flows` is still not an address `write` accepts. **Not yet tried against a real account**: the first save in a test account is the proof the plan asks for.
10. **Turning a journey flow on or off** (`setJourneyFlowStatus`): one `PATCH /api/flows/{id}` with `status: live` or `status: draft`, built by the client (`journeyFlowStatusBody` in `lib/providers/klaviyo/journey-flow.ts`; Klaviyo's Update Flow Status sets the flow and all its actions). FLOW-104, step 4 of `docs/FLOW_LEFT_A_CART_PLAN.md`. Only when the workspace owner clicks Turn on or Turn off on a flow GROS saved, with the owner's switch `JOURNEY_TURN_ON=on`, and only for the Klaviyo flow id in GROS's own record of that save; the page cannot name another flow, and `/api/flows/{id}` is not in the general write list. While the lock is on, the click reads nothing and changes nothing. Released, GROS first reads the flow (`GET /api/flows/{id}`): gone or archived stops the click. Before Turn on it also reads the store's events and every page of the flows the start event already starts: another flow there that is live or manual, or whose status GROS cannot read, stops it ("people would get both"), GROS's own flow must be among them, and an answer GROS cannot read in full stops it too. What GROS is about to ask is recorded before the change (`ask_journey_flow_sending`); without that record nothing is asked. After the change GROS reads the flow again and says on or off only when Klaviyo does; one write per click, never repeated. GROS never turns a flow on by itself, and never changes the status of the store's own flows. The Smart Sending setting writes nothing to Klaviyo: it is read when a flow is saved (item 9).

## The key

The Klaviyo key stays encrypted in the database and is read only by the server jobs that need it. It is never returned to a model, a tool, a log, a chat or the repository. It goes only into the request header to `https://a.klaviyo.com`; error messages name the address's path only, and the logger refuses fields named like a secret or an authorization header.
