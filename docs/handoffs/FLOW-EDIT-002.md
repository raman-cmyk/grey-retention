# FLOW-EDIT-002 — Moderate emails, and Send to my phone

Date: 2026-12-30

- Status: review
- Branch: `claude/flow-edit-002-179857751825948`, from `main` at `9ac4aec`
- Owned paths: `features/journey/live-edit/phone.ts`, `features/journey/live-edit/phone-send.tsx`, `lib/providers/klaviyo/preview-send.ts`, `features/journey/email-frame.tsx`
- Owner request: "the designs looking too huge, may be find a way to make it reasonably moderate, also need a send to my phone feature here".
- Delivered: emails on the flow page, the edit page and the page of a flow GROS built are drawn at most at 65%, in the middle of the pane. "Send to my phone" on the edit page and on the check screen sends one real test email of the version shown to the owner's own address (filled in, can be changed).
- How: Klaviyo's Create Template Preview Send Job (item 13 of `docs/KLAVIYO_WRITE_LOCK.md`). GROS has no email sender of its own for this.
- Reading of the ask: "send to my phone" is an email the owner opens on the phone. Text messages cannot be tested this way.
- Migration: none. AI: none, so no prompt entry.
- Changed contracts: `KlaviyoClient` has an optional `sendTemplatePreview`.
- Switches: none new. It needs `KLAVIYO_WRITE_LOCK=unlocked` and a key with read and write for Templates.
- Tests: `features/journey/live-edit/phone.test.ts`, `edit-screen.test.tsx`, `tests/e2e/live-flow-edit.spec.ts`.
- Known limits: not tried on a real Klaviyo account. Klaviyo's docs do not say which subject and sender a test has. Klaviyo fills it for a made-up person, so names and products can be empty. Klaviyo allows 100 test emails a day.
