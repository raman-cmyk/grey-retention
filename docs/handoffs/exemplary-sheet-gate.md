# Sheet quality approval for the inbox

The Manual signup Sheet's `Brand fit` value must be exactly `Exemplary emails` before a brand or its originals can enter the curated inbox. Outcome tracks signup work and does not grant quality approval. Missing, Decent, Should outreach, and conflicting duplicate grades fail closed.

The current manual grade overrides legacy approvals for the same domain. Intake rechecks approval before and after downloading each original. The shared display and reference-use gate rechecks the current catalog, hiding previously imported originals when approval is withdrawn without deleting mailbox messages or historical records. A later explicit promotion restores eligibility, including older mail.

No credentials, schema changes, dependencies, paid AI calls, or outbound messages are introduced. Existing scheduled intake and deduplication remain in place.

Validation: 607 tests across 76 relevant suites passed, including downgrade, reapproval, stale legacy approval, missing quality column, conflicting duplicate grade, and approval withdrawal during intake. Typecheck and changed-file lint passed.
