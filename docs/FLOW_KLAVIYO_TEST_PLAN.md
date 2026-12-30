# The first real test of a GROS flow in Klaviyo

For Raman. Written 29 December 2026. **This is a plan. Nothing in it has been done, and nothing in Klaviyo changes until you say yes to a step.**

Goal: see one flow built by GROS work in a real Klaviyo account, from Save to results, with only you and a few test addresses in it. Until now everything was tried with sample data only.

## The lock opens for one account only

The write lock used to be one switch for the whole server. Open, GROS could write for **every** connected store. Now it can be opened for **one Klaviyo key only** (FLOW-125). Every other store stays locked.

- In Vercel you set `KLAVIYO_WRITE_LOCK` to `only:` and then the key exactly as GROS shows it in Settings, with the dots, for example `only:pk_ABCDE••••••••WXYZ`. Never the whole key.
- A wrong or half-typed value keeps everything locked.
- **Admin → Operations → Go-live switches** says it in plain words: locked, open for one key, or open for every store. Look there before you start.
- Also for the test account, only flows and their emails are open. Campaigns, popups, lists and segments stay locked.

If "Klaviyo writing" already says "Open for every connected store", tell Claude first. The new value would then lock the other stores. Shoppers who sign up in their live popups would then get no welcome email.

## What you need

1. **A Klaviyo account only for testing.** No real customers in it. Fill in the sender address and the postal address Klaviyo asks for.
2. **A GROS workspace only for testing**, connected to that account, with setup finished and a design pack chosen. The key needs Read/Write for Campaigns, Segments, Templates, Images and Flows; GROS names any area that is missing.
3. **Five email addresses that you can open.** With Gmail you can use one inbox: `name+a@…`, `name+b@…` and so on.
4. For part 2 only: a **Shopify development store** connected to the test Klaviyo account. It gives real carts and orders without real money.

## Part 1: Welcome (no shop needed)

Welcome is the best first flow. It starts when someone joins a list, and its first email goes out at once.

| #   | You do                                                                                                                                                               | What should happen                                                                                                                 | If not                                                      |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| 1   | In Klaviyo, make an empty list "GROS test". Set it to single opt-in. Archive any ready-made Welcome flow.                                                            | GROS shows Welcome as not built.                                                                                                   | Send Claude a screenshot.                                   |
| 2   | In GROS, build Welcome (emails only) and let your Claude design the 3 emails.                                                                                        | 3 emails ready.                                                                                                                    | Same.                                                       |
| 3   | In the chat, ask: "Send email 2 after 1 hour" and then "Send email 3 after 2 hours".                                                                                 | The steps show the new times.                                                                                                      | Same.                                                       |
| 4   | In Settings, turn **Smart Sending off**. It is on by default, and then Klaviyo skips a person who got an email a short time ago, so emails 2 and 3 would not arrive. | The switch is off before you save.                                                                                                 | Do not save yet.                                            |
| 5   | Click **Save in Klaviyo as a draft** and choose the list "GROS test".                                                                                                | One new flow in Klaviyo, status Draft, 3 emails named Email 1, 2 and 3, with pictures. No second copy.                             | Stop. Nothing is sent. Send Claude the words GROS shows.    |
| 6   | Open the flow in Klaviyo and look at the waits, the sender, and the rule "can receive marketing" on each email.                                                      | 0, 1 and 2 hours after joining. The rule is on every email.                                                                        | Stop.                                                       |
| 7   | Click **Turn on** in GROS.                                                                                                                                           | GROS says Live, and Klaviyo says Live.                                                                                             | Turn off in Klaviyo. Stop.                                  |
| 8   | Add person A to the list, with agreement to emails.                                                                                                                  | A gets all 3 emails.                                                                                                               | Turn off. Stop.                                             |
| 9   | Add person B to the list **without** agreement. After 30 minutes, let B agree.                                                                                       | B does not get email 1. B gets emails 2 and 3.                                                                                     | **Turn off at once.** GROS must never write to such people. |
| 10  | Read A's emails on a phone and a computer. Click a link and the unsubscribe link.                                                                                    | Right pictures and links. After unsubscribing, A gets nothing more.                                                                | Send screenshots.                                           |
| 11  | Click **Edit this flow**, change one sentence of email 1, push it live. Then add person C, with agreement.                                                           | C gets the new sentence.                                                                                                           | Put the old version back.                                   |
| 12  | One to two hours after the last email, compare the flow's page in GROS with Klaviyo.                                                                                 | Same Sent and Clicked for the flow and for each email. (Sales stay 0: there is no shop yet.) GROS keeps numbers for up to an hour. | Send both screenshots.                                      |
| 13  | Click **Turn off** in GROS. Add person D, with agreement.                                                                                                            | Klaviyo says Draft. D gets nothing.                                                                                                | Turn off in Klaviyo.                                        |

Do step 10's unsubscribe only after A has all 3 emails.

## Part 2: Left a cart, with a test shop

Only after part 1 is right. Same start: build, short times, Smart Sending off, save, look, turn on.

| Person | Does this                              | Should get                      |
| ------ | -------------------------------------- | ------------------------------- |
| E      | Adds a product to the cart and leaves  | Both emails, with that product  |
| F      | Adds to the cart, then orders          | Nothing after the order         |
| G      | Adds to the cart, then starts checkout | Nothing after starting checkout |

All three must first have agreed to emails. Then E orders from a link in the email, and we compare Sales in GROS with Klaviyo.

After that, one more check with Thank you: a first order starts "Thank you" and not "Second order"; a second order the other way around.

## Not in this test

- **Texts (SMS).** They cost money and need a registered number. Until they have their own test, no flow with texts should be turned on for a real store.
- **Back in stock** and flows for subscriptions. Later, one at a time.

## Rules that keep it safe

- Only the test account is open for writing. Only test addresses are in it.
- You click Save, Turn on, Push to live and Turn off yourself. Claude does not.
- Never paste a Klaviyo key in the chat. It goes only into GROS.
- **To stop everything:** turn the flow off in Klaviyo. Then remove `KLAVIYO_WRITE_LOCK` in Vercel and deploy again: GROS is locked for all stores.
- When the test is over, the lock goes back on. Opening it for a real store is a new decision by you.

## The order

1. The one-key lock goes live. Nothing is opened by it.
2. You make the test account, the test workspace and the addresses.
3. You tell Claude clearly that the lock may be opened for that one test key. Then you set `KLAVIYO_WRITE_LOCK`, `JOURNEY_SAVE=on` and `JOURNEY_TURN_ON=on` in Vercel and deploy again. The last two work for every workspace, but the lock still stops the others.
4. Part 1, then we fix what we find, then part 2.

## For the builder: what each step proves

Numbers are those of "Must be proved first" in `FLOW_LEFT_A_CART_PLAN.md`: step 5 and 6 prove 1 (with a list) and 2; steps 7 and 13 prove 5 and 6; steps 8 and 9 prove 7; part 2 proves 1 (with an event), 4 and 8. Step 12 also proves that Klaviyo keeps GROS's message names (FLOW-124). Still open after this test: 9, 10 and 11.
