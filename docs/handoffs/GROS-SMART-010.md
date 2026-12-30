# GROS-SMART-010: fixes from the review of 006, 007 and 008

Status: built and tested on fakes; not tried with the live AI.
Lane: AI. Branch: with GROS-SMART-002 to 009.
Owned paths: none new.

An independent review read 006 to 008. No read could reach another store. These mistakes were found and fixed.

## The button that keeps a brand day (008)

- A plain number counted as a date: "our fair is in May, we have 15 seats" could offer 1 May. Now a month needs its name, or a full date in numbers.
- "Put it on Holidays" and "the shop is closed on Sundays" took the button away. Now only the sentence with the day counts, and the page name is no closed day.
- "We don't send on 14 March", "we are away 14 March" and "no emails that day" give no button.
- New wordings work: "14 and 15 March", "14, 15 and 16 March", "14. 3.", "2027/03/14", "14-Mar-2027", "the first of May", "our anniversary is tomorrow".
- A year counts only next to the day, or when it is still ahead. "We launch 2000 candles on 14 March" works; "14/3/28" is 2028, never 2027.
- "our" or "the" no longer ties a name to a day.
- When the day is in Holidays for one year only and he asks for every year, he is told so.

## Popups in Ask GROS (007)

- A popup that was off for a month was told as "0 emails". Now GROS says that nothing was counted lately and that the total is on the popup's page.
- Right after a popup goes live GROS no longer says that the line in the theme may be missing.
- The advice to check that line has a button to the page that shows it.
- A popup that is off no longer shows new words that nobody saw. A failed read of warnings or tests is told.
- An owner who archived his only popup is not told that he never made one.

## The popup's own chat (006)

- "None" and "could not be read" are now two different answers.
- Test numbers are named "could have seen": they are counted before the popup opens.
- "Show it after 10 seconds" is something GROS changes itself; the instructions said both.

## Contract changes

- Prompts: `gros-assistant` 2026-12-30.5, `popup-editor` 2026-12-30.2. No migration, no screen change.
- `readPopupAnswers`, `readPopupTests` and `readPopupAlerts` have a last argument `strict` that throws on a failed read. The pages do not use it.

## Limits

- The total of all time is not in Ask GROS: that count is for members only and needs a migration.
- "Send the launch email tomorrow" is kept from becoming a brand day only by the instructions, not by code.
- Two names for one day ("Our anniversary", "Brand anniversary") can both be saved when the AI does not read Holidays first.
