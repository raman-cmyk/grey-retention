# FLOW-125 — The Klaviyo write lock can open for one key only

Date: 2026-12-29

- Status: review
- Branch: `claude/flow-125-klaviyo-test`
- Owner request: "Plan a Klaviyo test", then "Build one-account limit". This is not leave to open the lock: that needs a separate, explicit instruction.
- Plan of the test: `docs/FLOW_KLAVIYO_TEST_PLAN.md`
- Owned paths: `klaviyoOneKey` and `klaviyoKeyUnlocked` in `lib/env/server.ts`; `lockGuard`, `keyOf`, `mayWrite` and `keyUnlocked` in `lib/providers/klaviyo/client.ts`; "Klaviyo writing" in `features/operations/live-switches.ts`; `docs/KLAVIYO_WRITE_LOCK.md`.
- What changed: `KLAVIYO_WRITE_LOCK=only:<first 8><dots or :><last 4>` opens the lock for the key it names, and only for flows, their steps, templates, pictures and one test email (`oneKeyWrites`). The client and `fetchTransport` compare the key of each request. A value GROS cannot read keeps everything locked. `unlocked` works as before, and so does no value.
- Changed contract: `KlaviyoClient` has an optional `keyUnlocked()`. Code that holds a client asks `mayWrite(client)`; code without one keeps asking `klaviyoWritesUnlocked()`, which is false while one key is open.
- Still locked while one key is open, for every store: campaigns, popups with their list, sign-ups and welcome email, segments and suppression, the Klaviyo connector (MCP). A half-open popup could promise an email that never comes, and GROS makes the savings segment without a click.
- Migrations, prompts, dependencies: none.
- Tests: `write-lock.test.ts` (own key, other keys, the header in `fetchTransport`, values it cannot read), one test each for Save, Turn on, Push to live and Send to my phone, and the switches page.
- Known limit: the name of a key is 9 of its characters, not the whole key. Klaviyo makes the keys, so nobody can choose one that matches.
- Follow-up, not part of this task (it was there before): while the lock is not open for every store, popup screens still say that new emails land in Klaviyo (`features/popups/ready-screen.tsx`, `editor.tsx`), but GROS keeps them. A popup whose welcome email went live while the lock was open for all gives neither code nor email once the lock closes again (`emailOn` in `features/popups/actions.ts`, `ready-model.ts`, `checkWelcomeFlow`).
