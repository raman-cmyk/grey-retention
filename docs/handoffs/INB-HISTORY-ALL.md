# INB-HISTORY-ALL

Status: in progress. Owner requests all historical mail from every currently Exemplary brand, plus continued automatic intake. Earlier collection display verification did not establish mailbox completeness.

Owned paths: features/inbox/observer-transport.ts, discovery-subscriptions.ts and tests, observer-access.ts and tests, worker.ts and tests; lib/providers/inbound-capture.ts; docs/PROJECT_TODOS.md and this file. Integration may require Inspiration pagination if the full history exceeds its existing display ceiling.

Plan: read both configured Gmail mailboxes over read-only All Mail/Spam/Trash with no date cutoff, using fresh approved brand and explicit sender mappings. Preserve original identity and approval rechecks, existing IDs and leases. Add count-only scan evidence; drain bounded intake after release and compare approval/visible counts. Missing website mappings remain a reported gap, never guessed.

Contracts: optional count-only history scan evidence on InboundListing and poll result. No schema, credentials, AI or outbound-mail changes. Prior release notes are preserved in git stash.

Validation and release evidence: pending.
