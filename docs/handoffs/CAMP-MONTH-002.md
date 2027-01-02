# CAMP-MONTH-002: Choose the planning month and honor weekly frequency

Status: implementation complete; final validation in progress.

Owner request: choose the month to plan, add “Plan remaining days”, and correct the identical February totals for four and five emails per week.

Owned paths: month planning setup/range helpers, Campaigns screen, plan-size validation and board controls, GROS monthly planning instructions and existing prompt guide, related tests, and this handoff.

The planner opens on the viewed current/future month. Past views start on the current month. Setup offers a month picker and a “Plan remaining days” shortcut, keeping the form's other choices. The selected month is in the route, so its holidays and campaigns are read again. Holiday defaults update without replacing the owner's date choices or notes. Only future days are planned, consistent with the existing creation guard: the current month's range starts tomorrow. An exhausted month disables planning and asks for another month.

Counts are the weekly frequency multiplied by the selected days divided by seven, rounded to whole emails (at least one when there are days). A full 28-day February is 16 at four/week and 20 at five/week. Leap February is 17/21; a 31-day month is 18/22.

## Contracts

- `maxPlanCampaigns` is 22, the supported maximum frequency over the longest month. The plan schema, board limit and design request validation share it.
- `MonthPlanIntro` accepts `changeMonth`. A stable setup key preserves the form while the route and the selected month's data update.
- Long plans can shorten their rationale further while retaining every email's date, title and reference. Approval now refuses an answer that still exceeds the existing storage limit instead of attempting an invalid save.
- The existing `gros-assistant` admin library entry reads the updated runtime instructions, version `2027-01-02.3`; its guide includes the selected period and count. Shortfalls caused by closed/occupied days or audience/spacing rules must be explained.

No migration or new dependency. Authorization, closed days, occupied dates, audience checks, and owner approval remain in force.

## Validation

- Initial focused run: 98 checks passed across range/count calculations, month setup, form preservation, plan storage, approval, design requests and prompt inventory (`--maxWorkers=2 --testTimeout=30000`).
- Changed-file ESLint and Prettier passed; whitespace check passed.
- Full unit suite, production build, typecheck and local browser verification are in progress. The broad parallel run has hit timing failures in existing UI tests; these will be checked separately.
