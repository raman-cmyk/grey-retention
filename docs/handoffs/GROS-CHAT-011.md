# GROS-CHAT-011 — Tool-using Ask GROS

The previous Ask GROS matched a few saved-data keywords and refused other questions, including LTV. The owner requested a capability upgrade and a direct Composer comparison. One LTV prompt was tested in Composer; the account then reached its weekly usage limit. No customer figures, source code or proprietary prompt text from that comparison are retained here.

Ask GROS now saves each question atomically before metered work, runs a bounded agent through the existing AI budget/memory gateway, persists tool checkpoints and a final answer, and resumes interrupted work through an authenticated polling route. The native Klaviyo analytics endpoint and account readers support investigation; brand, products, offers, GROS results, plans and authorized reference subjects supply workspace context. Follow-up history is included. Email copy is a draft artifact, and existing owner actions can be offered for plans, planned email builds and revision-bound goal proposals.

The optional remote Klaviyo MCP connection uses OAuth with dynamic registration and PKCE. The owner authorizes it from Workspace context. Tokens and verifiers live in Vault; a callback must match the already connected Klaviyo account. The MCP endpoint is read-only and the client independently permits only named read tools. Ordinary API access remains available without MCP. The integration does not provide a general endpoint for invoking the full Composer agent.

## Contracts

- `gros_turns`: private/shared chat visibility, actor-scoped request idempotency, a leased bounded worker, admission limits, durable checkpoints and answer replacement. No campaign write authority is carried by display JSON.
- `gros-answer-v1`: optional draft, source/work and suggested workflow fields. Older messages remain readable.
- `POST /api/ksql-ask` is added to the exact read-only report allowlist with its beta revision. No other write lock is relaxed. Analytics is account-enabled beta functionality and uses Klaviyo AI allowance. A turn runs at most two native analytics requests; a lost result is not automatically repeated through another route.
- Per-workspace MCP sessions and connections, service-only Vault access, single-use OAuth state, account matching and refresh leases. The UI exposes connection status, never tokens.
- No dependency, model default, provider credential or deployment setting is changed.

## Validation

Production build, formatting, lint and typecheck pass locally. Hosted CI and database checks passed on revision `2529434`; the first hosted unit run passed 5,334 tests with 35 existing skips. Focused assistant/provider checks (74 tests) and the final escaped-answer/worker regression suite (17 tests) pass locally. The browser run caught an ambiguous assertion matching two valid replies; retries then hit the admission limit. The existing history journey also sent 51 metered questions. The corrected journeys wait for completed replies, isolate the open-ended test in a fresh local workspace, and seed pagination history only on the disposable loopback database. A SQL assertion verifies that the seventh metered question within a minute is rejected. Final hosted verification is pending; Docker is unavailable locally.

## Practical limits

- MCP needs an owner authorization in Klaviyo; a connected API key cannot substitute for that OAuth grant.
- The beta analytics API must be enabled for the account. Missing access and exhausted credits are reported as unavailable, never as zero results.
- Analytics can lag activity; definitions, warnings and partial-result status are supplied to the assistant. Generated SQL is not retained by the API adapter.
- Account tools are bounded pages, not complete-account counts. Inspiration supplies subjects, not a competitor’s private performance.
- Draft flow structures and segment rules can be discussed; this change does not introduce arbitrary flow publishing, segment writes, customer edits, sends or deletes. Existing workflow commands remain the authority for actions they already support.
- Composer parity is not claimed. Broader live comparisons were blocked by the account’s weekly limit.

The owner explicitly approved publishing to `raman-cmyk/grey-retention` and deploying after hosted checks in the continuation of this task (5 December 2026). Publication and hosted verification are now in progress.

Hosted polling diagnosis: SQLSTATE `25006` in PostgREST's read-only transaction for STABLE RPCs. The shared mutation guard acquires a tenant row lock. Both new status RPCs now check the same active membership through the non-locking predicate; explicit read-only-transaction tests cover saved turns, privacy refusals and MCP status. Chat navigation also avoids competing replace/refresh operations. Final hosted confirmation is pending.

Release: PR #704 merged as `26969fd` after CI/build, 5,340 unit tests, 4,740 database assertions, 154 browser journeys (26 existing skips) and concurrency checks passed. Both migrations and the production deployment are verified. The first live model request reached the worker's 25-second cap. The follow-up uses the configured model timeout up to 60 seconds and retains pending tool requests across slices, with a regression test for resuming a slow decision without purchasing it twice. No global model defaults, credentials or schema are changed. Live completion and MCP consent remain pending.

PR #705 is deployed as `a1a2a85`, with its hosted CI/browser checks passing. Live diagnosis: the planning model answered a minimal request in 31 seconds but the draft request still timed out at 60 seconds. GROS's interactive agent therefore selects the existing copy tier and minimum reasoning, leaving all global provider defaults and Klaviyo tools intact. The model prompt version is `2026-12-05.2`. The OAuth consent screen is prepared with optional prompt analytics disabled; the owner's grant is pending.

GROS-CHAT-011 analytics intent follow-up: PR #706 is deployed as `02c5b36`; production drafted branded copy in about 8 seconds and revised it in 4 seconds while retaining the exact subject. The native analytics endpoint returned real account data, but the assistant had rewritten an LTV request into average revenue per order. Both API and MCP dispatch now preserve the original user question alongside the secondary proposed scope, with explicit lifetime-value definitions and a no-truncation limit. Original tool identity is retained for durable checkpoint deduplication. Three regression tests cover native dispatch, MCP dispatch and refusing oversized context without buying a query. No SQL, global model defaults or sending permissions change. Live LTV re-verification is pending. Same-brand Composer benchmarks now cover LTV, copy and a read-only flow audit; these observations do not establish Composer parity. MCP account approval is still pending.

The same-brand follow-up verified native flow-definition reads, but the generated step table stopped mid-row. Replies that interpret account tool observations now use low reasoning on the same copy-tier model; simple drafting retains minimum reasoning. The response instructions require complete sentences/rows and distinguish performance summaries from configuration or message-content audits. The worker regression checks both reasoning paths. No table renderer change was made: the saved model answer itself was partial.
