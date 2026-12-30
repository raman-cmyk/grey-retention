# GROS-SMART-011: "we are closed 3 to 10 January"

Status: built and tested on fakes; not tried with the live AI.
Lane: AI. Branch: with GROS-SMART-002 to 010.
Owned paths: `features/gros/closed-offer.ts`, `features/gros/closed-said.ts`, `features/gros/save-closed.tsx`, `features/holidays/closed-days.ts`, `tests/e2e/gros-closed.spec.ts`.

## What the owner sees

He types "We are closed 3 to 10 January" in Ask GROS. Under the reply is one button: "No campaign emails: Sun 3 January to Sun 10 January 2027". After his click:

- "Plan next 15 days" puts no email on those days. The planner already had this rule ("a day with no emails"), but only the sample store filled it.
- "What to send next" on Campaigns suggests no email on those days.
- GROS knows those days in every later chat. A month plan it makes in the chat names each email that lands on a closed day; it never drops one without a word.
- The day that "Launch a sequence", "Send an email", "Send again" and the add buttons on Campaigns fill in first is a day he is open. He can still pick any day.
- Settings, Holidays shows them as "Closed", with Delete.

## How it works

- The model fills `closed` {from,to}. Code (`closedOffer`) offers the button only when he typed that stretch himself, in this chat, in a sentence that says closed, away or no emails (also in German, French, Spanish, Italian, Dutch and Portuguese). "Next week", "this weekend", "closed in August", "closed until 10 January", "for two weeks from 3 January" and "back on 11 January" (then the 10th is the last day) work too.
- `closedStretches` (`closed-said.ts`) reads his text by itself, without the days the model heard: each word becomes a day, a month, "to", "and", "back on" and so on, and only fixed patterns of those make a stretch. The button shows only when the model's days are exactly one of those stretches. So "5 January and 12 January", "1 January and 27 to 31 January" or "3 to 5 and 20 to 22 January" is never one long closure; GROS sets the first and asks for the other.
- Each part of a sentence is judged first (`read` in `closed-said.ts`): closed, open, or about something else. Only days in a closed part count. What the code only half understands gives the help line, never a button.
- "Until 4 January" starts today only when he names no earlier day, also not in the sentence or message before. "Open until 23 December, then closed until 4 January" gives the help line.
- "Next week for inventory" is all of next week. "In August for inventory" can be a part of it, so it gives the help line.
- The button is an extra: when reading his days fails, the reply is saved without it (`closedUnder` in `worker.ts`).
- The day he opens again is open: "closed 3 and 4 January, back on 5 January" is 3 to 4 January. With an open day in the middle ("3 to 10 January except 5 January") there is no button, only the help line.
- He types "dont", "were closed", "3jan-10jan", "tmrw": these are read as he means them.
- A part is not the whole: "two days next month", "one Saturday in August" and "the last week of January" offer nothing.
- Days about something else in the same text are left out: "our sale is on 4 January", "20% off until 10 January", "plan 4 emails between 3 and 20 January", "we moved the holiday from 5 to 8 January".
- "Not closed", "we close at 5", a question ("Are we closed ...?"), "when we were closed" and weekly days ("closed on Sundays") offer nothing.
- When GROS heard closed days but code can't find them, he reads one line: "To keep days free of campaign emails, write the first and the last day in one message, like: closed 3 to 10 January." (`closedHelp`). It shows when GROS heard closed days and one of his last two messages names a day, but not after a clear "not closed", a question, or words about a sale only.
- Only the owner sees the button. The action and the database check his role and the days again. A second click saves nothing twice.
- The line about planned emails on closed days stands first in the reply, so a very long reply can't lose it.
- When the closed days can't be read, the plan stops and is tried again. It never plans as if there were none. The chat says that they are unknown.

## Migration

`20261231235000_closed_days.sql`: table `closed_days` (first and last day, at most 93 days long, at most 50 that are not over), commands `save_closed_days` and `delete_closed_days`, both owner only and written to `workspace_events`. Members and the worker can read. It is its own table, not a kind of holiday: everything that reads holidays plans emails for them. The app works before the migration is there: then nobody has closed days.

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

## Reviews

Three independent checks of the reader found real mistakes. All that block a merge are fixed, and most of the sentences they named are tests in `closed-said.test.ts`.

1. First version: two closures joined into one long one, the reopening day saved as closed, a part of a month saved as the whole month, clear sentences with neither button nor help line, and a paid reply lost when a very long message got the line about closed days. The reader was written again.
2. Second version: "until" always started today, "on the 11th we are open again" was missed, a part of a month was taken as the whole month in other languages, "not closed" was read as closed in five languages, and typing without apostrophes gave nothing. Now each part of a sentence is judged first.
3. Last check of the fixes: "closed on Friday, back next week" stopped the reader with an error, and GROS would have lost its whole reply; "We go on holiday 24 December. No emails until 4 January" started today; "we are working 3 to 10 January" counted as closed.

An exhaustive test takes each two of eight closures, in both orders, six ways of writing and every joining word: they must give exactly those two.

The second review also found: a product search where "men" put every "Women" product before the named cap (exact words come first now), a hand-made request with a bad date that threw an error, and a cut reply that did not say it was cut.
