# WIN-IDEAS-001: winning ideas to build on

Status: ready for review. Branch `claude/project-thread-gtnbyd`.

Owner, 2 Jan 2027 (point 11): February offered "Cyber Monday Evening Reminder" and "Santa hid the code" to send again. GROS must take a winner apart, reuse what made it work, and drop its old code, dates, prices, season and sold-out products. The section is now called "Winning ideas to build on".

Owned paths: `features/winning-ideas/`, `features/campaign-workspace/winning-ideas*`, the winners section of `month-plan-intro.tsx`.

## What it does

1. Up to six best past emails (`pastWinners`, the last 90 days first) are read from Klaviyo once (GET only): words, words on pictures, audience names.
2. Agent `winning-email-reader` writes for each: element, angle, layout, story structure, button and whether it needs an offer or a deadline. Kept in `winning_emails`. Results stay in the Klaviyo history and are joined when read.
3. Agent `winning-idea-maker` turns them into at most one idea each for the month. It never sees the old email's name or words. Kept in `winning_ideas` until the winners or key dates change.
4. `clean.ts` checks every text in code: codes, prices, percents, dates, holidays not in that month, the wrong season, products not for sale. What fails gets one more try, then it is left out. The old email is never offered as a fallback.
5. The screen shows four at most, with the old email as the source. "Needs an offer" and "Needs an offer that ends" are set by code when the words say so.
6. `winningIdeaLines` tells GROS what to keep for the picked ideas. Without a pick GROS gets all that fit and chooses.

## Contracts

- Setup op `winningIdeas { month }` replaces `winners`. It makes the ideas when they are not there. A lease keeps two pages from paying twice.
- `readWinningIdeas(db, tenantId, month)` reads only what is stored (no AI, never throws), for `month_research`.
- `useWinningIdeas` starts the work; call it where Plan my month opens.
- Migration `20270102000300_winning_ideas.sql`: two tables, members read, only the server writes.

## Limits

- Not tried with the live AI or a real Klaviyo account. In the browser test the ideas are made up.
- The first time in a month it takes some seconds of AI and uses credits.
- An email that is one picture is only understood after the hourly angle read has read its pictures.
- A text that names a sold-out product by another name is not caught.
- "Use again" and GROS suggests are unchanged.

Tests: `features/winning-ideas/*.test.ts`, `winning-ideas.test.tsx`, `supabase/tests/winning_ideas.test.sql`, `tests/e2e/month-board.spec.ts`.
