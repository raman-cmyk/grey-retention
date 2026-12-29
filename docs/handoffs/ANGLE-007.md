### 2026-12-29 — ANGLE-007 — The past email reader is less shy

- Status: review
- Branch/worktree: `claude/angle-007-reader`
- Owned paths: `features/angles/email-reader.ts` (the reader's instructions only).
- The first live reading with `email-angles-v5` (ANGLE-006) no longer put the store's slogan under every email, but gave 25 of 28 emails no angle, also three emails built on reviews. Its instructions named four kinds of email that "often have none", which is not needed any more: code already keeps the slogan apart and drops an angle that rests on it.
- `email-angles-v6` tells the reader that most emails that show a product give a reason, also inside a story, a joke, a game or a sale, and says when there is none: a bare sale reminder or a list of names and prices. The rules on discounts, holidays, medical claims and never guessing are the same.
- Changed contracts: none. The template in the prompt library follows the code by itself.
- Migrations: none.
- Verification run: see the pull request. The old and the new wording were also tried on ten made-up emails with another small model: both answered well, so that trial shows the new wording does no harm, not that it cures the live one.
- Known issues: not tried on the live model before the deploy. Emails read before keep their answer until they are marked to be read again.
- Next consumer: none.
