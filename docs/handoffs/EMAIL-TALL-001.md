# EMAIL-TALL-001: an email to pick is three times as tall as wide

Status: ready for review.

Owner, 31 Dec 2026: "anywhere you are showing people places to pick emails the height should be 3x the width, so that they can see the whole width".

## What it does

- One size everywhere: `aspect-ratio: 1 / 3`. The email is drawn at 660 × 1980 (`lib/email-preview.ts`, and `.campaign-design` in `app/styles/campaigns.css`) and made smaller to fit. 660 and not 600, because emails turn to their phone layout at 600 and under.
- Places: Plan my month (designs and Change design), Send an email, holiday designs and the designs on Campaigns, Launch a sequence, the setup window, the design search (also in Audiences), recent emails of a followed brand, Competitors, the inbox and library in the admin.
- A stored picture is never cut at the sides any more. A white email has a thin edge.
- The scale works in browsers that can't divide lengths in CSS.

## Not changed

- The emails of a design pack on Flows: they already show from top to bottom.
- An email that is already chosen, checked or approved: not a place to pick.

## Limits

- An email drawn wider than 660 is still cut at the right.
- Checked with made-up emails, not with real ones.

Tests: `tests/e2e/month-board.spec.ts` measures the cards, `library-grid.test.tsx`. No migration, no new dependency.
