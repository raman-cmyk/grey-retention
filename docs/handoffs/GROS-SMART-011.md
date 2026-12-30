# GROS-SMART-011: "we are closed 3 to 10 January"

Status: built and tested on fakes; not tried with the live AI.
Lane: AI. Branch: with GROS-SMART-002 to 010.
Owned paths: `features/gros/closed-offer.ts`, `features/gros/save-closed.tsx`, `features/holidays/closed-days.ts`, `tests/e2e/gros-closed.spec.ts`.

## What the owner sees

He types "We are closed 3 to 10 January" in Ask GROS. Under the reply is one button: "No campaign emails: Sun 3 January to Sun 10 January 2027". After his click:

- "Plan next 15 days" puts no email on those days. The planner already had this rule ("a day with no emails"), but only the sample store filled it.
- "What to send next" on Campaigns suggests no email on those days.
- GROS knows those days in every later chat. A month plan it makes in the chat names each email that lands on a closed day; it never drops one without a word.
- The day that "Launch a sequence", "Send an email", "Send again" and the add buttons on Campaigns fill in first is a day he is open. He can still pick any day.
- Settings, Holidays shows them as "Closed", with Delete.

## How it works

- The model fills `closed` {from,to}. Code (`closedOffer`) offers the button only when he typed that stretch himself, in this chat, in a sentence that says closed, away or no emails (also in German, French, Spanish, Italian, Dutch and Portuguese). "Next week", "this weekend", "closed in August", "closed until 10 January", "for two weeks from 3 January" and "back on 11 January" (then the 10th is the last day) work too.
- The first and last day must belong together in his words: "3 to 10 January", "between 3 and 10 January", or every day by itself. "5 January and 12 January" or "3 to 5 and 20 to 22 January" is never one long closure; GROS sets the first and asks for the other.
- "Not closed", a question ("Are we closed ...?"), "when we were closed" and weekly days ("closed on Sundays") offer nothing.
- When GROS heard closed days but code can't find them, he reads one line: "To keep days free of campaign emails, write the first and the last day in one message, like: closed 3 to 10 January." (`closedHelp`). So he always has a way to save them.
- Only the owner sees the button. The action and the database check his role and the days again. A second click saves nothing twice.
- When the closed days can't be read, the plan stops and is tried again. It never plans as if there were none. The chat says that they are unknown.

## Migration

`20261231233000_closed_days.sql`: table `closed_days` (first and last day, at most 93 days long, at most 50 that are not over), commands `save_closed_days` and `delete_closed_days`, both owner only and written to `workspace_events`. Members and the worker can read. It is its own table, not a kind of holiday: everything that reads holidays plans emails for them. The app works before the migration is there: then nobody has closed days.

`lib/supabase/database.types.ts` is not generated again; `closedDb` in `closed-days.ts` has the types until then.

## Contract changes

- Prompt `gros-assistant` 2026-12-30.6 and its guide.
- `decisionSchema` and `answerSchema` have an optional `closed`; `answerSchema` also `closedHelp`. `CampaignPageData` has `closed` (null when unreadable). `NextIdeas` has an optional `closed`. `HolidaysPage` has `closed` (null when unreadable). `IdeaInput` has an optional `closed`.

## Limits

- Emails that are already scheduled stay scheduled, and flows keep running. The button's answer says so, and GROS is told to name the scheduled ones.
- A plan made before he saved the days keeps its emails; he makes a new plan or moves them.
- "Launch a sequence" and "Send an email" use the day he picks, also on a closed day. A holiday sequence keeps its holiday.
- A weekly closing day ("closed every Sunday") can't be saved.
- He can still be offered days by mistake when the closed thing is not his shop ("Preorders are closed 3 to 10 January", or a text he asks GROS to write). The button names the days and says "No campaign emails", and nothing is saved without his click.
- When the closed days can't be read, a month plan in the chat gets no line about them, and a first day on Campaigns may be a closed one.
- He can delete closed days in Settings but not add them there.

## Fixed in the same work, from the review of 009 and 010

- Describing a segment: short product words ("mugs", "hats", "tea", "knives") now find products beyond the first 200. More than 50 fitting products are named as left out instead of cut without a word (`segment-describe` 2026-12-30.2).
- Popup chat: a popup in Klaviyo with no visitor says "nothing counted in the last 30 days", not "no visitor yet".
