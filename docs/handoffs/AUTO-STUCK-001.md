# AUTO-STUCK-001: Autopilot emails that never got ready

Status: part 1 in review (2 January 2027). No migration in part 1.

## What the owner saw

Home said "Make and check each email, 0 of 8 ready" for hours.

## Why (read on the live store, nothing changed there)

1. **Text emails:** `letterHtmlProblems` allows one logo in a letter, and counted the logo in the owner's chosen footer (styles Logo, Logo and social links, Colour band) as a second picture. Every such letter stopped with `render_failed`, and so did its second try.
2. **Second tries:** `remake_autopilot_emails` only queues the email. The general sweep builds it, and the GitHub schedule runs hours apart instead of every 30 minutes.
3. **Designs:** they wait until the owner opens them in his own Claude. Home did not say so.

## Part 1: the footer is not part of the letter

`letterHtmlProblems` leaves out the marked footer (`withoutFooter`) before it counts pictures. A letter with a second picture of its own is still refused.

Test: every footer style, with a logo, through the real build steps and the hard checks (`letter-steps.test.ts`).

## Owned paths

`features/letter/checks.ts`, `features/email-build/letter-steps.test.ts`.

## Not tried

Live AI, a real Klaviyo.
