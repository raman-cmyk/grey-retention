# INB-HISTORY-ALL

Status: in review. Owner requests all historical mail from every currently Exemplary brand, plus continued automatic intake. Earlier collection display verification did not establish mailbox completeness.

Owned paths: features/inbox/observer-transport.ts, discovery-subscriptions.ts and tests, observer-access.ts and tests, worker.ts and tests; lib/providers/inbound-capture.ts; docs/PROJECT_TODOS.md and this file. Integration may require Inspiration pagination if the full history exceeds its existing display ceiling.

Implemented: read both configured Gmail mailboxes over read-only All Mail/Spam/Trash with no date cutoff, using fresh approved brand and explicit sender mappings. Preserve original identity and approval rechecks, existing IDs and leases. Add count-only scan evidence; drain bounded intake after release and compare approval/visible counts. Missing website mappings remain a reported gap, never guessed.

Contracts: optional count-only history scan evidence on InboundListing and poll result. Main discovery reserves a separate numeric UID range; existing manual UIDs remain unchanged to prevent database-key collisions with historical originals. No schema, credentials, AI or outbound-mail changes. Prior release notes are preserved in git stash.

Validation: 372 inbox tests pass across 49 files. Focused lint passes after removing unused test parameters. The previous revision passed all 11,412 unit tests, full static checks, typecheck and production build. Final review then corrected numeric UID compatibility; 67 focused tests and lint pass on that revision. Its full CI/browser checks and release/backfill verification remain pending. A local unbounded full-suite run exhausted resources and produced unrelated timing failures; repeat is bounded to two workers. No production claim is made until fresh scan evidence reports complete with zero pending originals.
