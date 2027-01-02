# CAMP-NAME-001: short campaign names on the calendar

Status: review. Owner request, 2 January 2027: long headlines break the Campaigns calendar.

## Why it happened

A campaign setup saved an email as `angle: "name: whole brief"` and never saved the name alone. Until an email was written, the calendar showed that whole text as its name. A failed text email kept it for good. The card also had no line limit.

## What it does

- `setup-plan.ts` saves the name as `title` in the plan's slot (`storedPlan`, optional). The brief in `angle` is unchanged, so the writer gets the same words.
- Campaigns already saved: the name is read from the front of the brief when the page loads (`shortTitle` in `lib/plain-subject.ts`). Nothing in the database changes. A name under 8 letters ("Sale: …") is not found there: at most 65 characters of the text then show.
- A name on the calendar takes three lines at most; the full name shows on hover.
- The window of a campaign that is not written yet shows the full brief under "About".

## Contract changes

- `storedPlan.slots[].title` (optional), `CampaignCard.brief` (optional).
- With `title` saved, `CampaignCard.setupTitle` is now filled for new text emails, as the code already expected (month board, Autopilot).
- `lib/plain-subject.ts` is shared with the Home redesign (branch `claude/project-thread-clr4nu`), same file in both.

## Owned paths

`features/campaign-workspace/{data,setup-plan,contracts}.ts`, `campaign-window.tsx`, `screen.tsx` (event name), `features/strategy/stored.ts`, `app/styles/campaigns-reference.css`, `lib/plain-subject.ts`.

## Migration

None.

## Checks

Unit tests, and `tests/e2e/campaign-looks.spec.ts` measures the height of a very long name. Made-up store only. Why those text emails failed ("Needs you") is not part of this task.
