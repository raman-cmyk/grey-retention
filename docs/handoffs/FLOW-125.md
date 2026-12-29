# FLOW-125 — First real test of a GROS flow in Klaviyo

Date: 2026-12-29

- Status: plan written, waiting for the owner. No code yet.
- Branch: `claude/flow-125-klaviyo-test`
- Owner request: "Plan a Klaviyo test".
- Plan: `docs/FLOW_KLAVIYO_TEST_PLAN.md`
- Proposed change, not approved: `KLAVIYO_WRITE_LOCK=only:<first 8>:<last 4>` opens the write lock for one key. Code that does not know this value stays locked, because it compares with exactly `unlocked`. The client and `fetchTransport` compare it with the key in the request's own header; `klaviyoWritesUnlocked()` is also called without a key in 10 or so other places (popup sign-ups, campaign drafts, the MCP path), and each of those must stay locked or learn which key it asks for. Changes `docs/KLAVIYO_WRITE_LOCK.md`, so it needs the owner's yes.
- Migrations, prompts: none.
