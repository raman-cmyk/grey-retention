# GROS-SMART-008: keep a day of the brand from the chat

Status: built and tested on fakes and the local database; not tried with the live AI.
Lane: AI. Branch: with GROS-SMART-002 to 007.
Owned paths: `features/gros/date-offer.ts`, `features/gros/save-date.tsx`, `tests/e2e/gros-date.spec.ts`

## Why

"Our anniversary is 14 March, remember that." GROS said honestly that it was not saved and sent him to the Holidays page, where he had to type it again. Planning reads that page, so a day he did not type there was lost.

## How it works

- The model fills `event: {name, date, every_year}` when he names a day of his brand (anniversary, launch, fair, his own sale).
- `dateOffer` (code, not AI) shows one button only when he typed that day and month himself in this chat, next to a word of its name. It reads "14 March", "March 14th", "14/3", "3/14", "2027-03-14" and month names in 15 languages. "Next Friday" counts only in English and only in the message he sent now.
- A day that comes once must be ahead, with the year he wrote, or the next time that day comes.
- The button says all that is saved: "Add to Holidays: Brand anniversary, 14 March, every year". Nothing is saved before his click, and only the owner sees it.
- The click runs `addHolidayOnce` (`features/holidays/actions.ts`): the same checks and database command as the Holidays page, and nothing is added when the same name is already there on that day.
- Not offered inside "Send an email" and "Launch a sequence".

## Contract changes

- `decisionSchema.event`, `answerSchema.event` (a field of its own). `relativeDays` in `owner-words.ts`. No migration, no new dependency.
- Prompt library: `gros-assistant` 2026-12-30.4, guide updated.

## Limits

- **Days he is closed are still not saved.** Holidays are days to email about, so saving "closed 3 to 10 January" there would do the opposite. It needs its own kind of entry (a migration) and a planner that leaves those days empty. Code refuses such a sentence in several languages; GROS says it is not saved.
- Several days in a row keep only the first day.
- 29 February every year is left to the Holidays page.
- "3/4" can mean two days: the button writes the month in words, so he sees which one before he clicks.
- If the same button is clicked in two windows in the same second, two entries are possible; he can remove one.

## Checks

- Format, lint, typecheck and build pass. All unit tests pass except `clone-agent-estimate.test.ts`, which only fails where fake AI is forced (see GROS-SMART-001).
- `gros-date.spec.ts` with a real click on the local database: offered is not saved, one click adds it once, a second click after a reload adds nothing, and it shows on the Holidays page. The answer in that test is written by the test. `gros-code.spec.ts` and `gros.spec.ts` pass too.
- Not checked: how well the live AI hears such a day in real messages.
