# Plan: the first journey flow, "Left a cart"

Status: **the screens of step 1 are built and in review (FLOW-101, 27 Dec 2026). Step 2 (the design job and the Build button) is built and in review (FLOW-102, 28 Dec 2026), behind `JOURNEY_BUILD=on`. Step 3 (Save in Klaviyo as a draft) is built and in review (FLOW-103, 28 Dec 2026), behind `JOURNEY_SAVE=on` and the Klaviyo write lock; it has run only against a made-up Klaviyo in tests. Still to be proved in a real test account, with the owner's release of the write lock: that Klaviyo accepts this flow in one request (points 1 and 2 below) and which product fields a real Added to Cart event carries (point 4; GROS now reads them from the store's own newest events at save time and uses only the ones it finds). Step 4 (Turn on, Turn off and the Smart Sending setting) is built and in review (FLOW-104, 28 Dec 2026), behind `JOURNEY_TURN_ON=on` and the Klaviyo write lock; it too has run only against a made-up Klaviyo in tests. Step 5 (the real test) is not done.** Owner decisions behind it are in `docs/PROJECT_TODOS.md` (Flows by customer journey).

## Goal

The owner clicks **Build** on "Left a cart". The client's own Claude designs the emails, GROS shows them, and GROS saves one complete flow in the store's Klaviyo as a draft. It sends only after the owner clicks **Turn on**.

## The flow

| Part           | Value                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------ |
| Starts when    | Someone adds to cart (Klaviyo's Added to Cart event)                                                   |
| Stops when     | They start checkout or place an order after entering                                                   |
| Email 1        | 1 hour later: their product and a link back                                                            |
| Email 2        | 1 day after they added to cart: common doubts such as fit, shipping and returns                        |
| Coming back in | At most once every 30 days for one person (proposed; Klaviyo support to be proved)                     |
| Discount       | None in the first version                                                                              |
| Smart Sending  | From brand settings, on by default                                                                     |
| Not included   | Texts (added later in FLOW-115), chat changes (FLOW-107, times in FLOW-117), flow results, other flows |

## What exists and what is missing

| Need                  | Today                                                                                         | Missing                                                                            |
| --------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Create a flow         | `createWelcomeFlow` in `lib/providers/klaviyo/client.ts`: list trigger, one email, fixed body | Event trigger, exit filters, waits, two emails                                     |
| Never make it twice   | Claim token and lookup by exact name in `features/popups/welcome-server.ts`                   | The same for journey flows                                                         |
| Turn on or off        | `setWelcomeFlowStatus`, only for a flow GROS made                                             | The same for journey flows                                                         |
| Design in Claude      | `client_design_jobs`: 60-minute lease, reclaim after it ends, 3 attempts                      | A job belongs to exactly one campaign (`campaign_id` is required and unique)       |
| Know what a flow does | `readFlows` keeps the name, status and trigger type                                           | Which event starts it, and its messages                                            |
| Know the signals      | `lib/providers/klaviyo/catalog.ts` reads metrics and events                                   | A check that Added to Cart arrives, and when it last did                           |
| Show the left product | Emails use fixed catalog products                                                             | A product block filled from the cart event, with a safe version if data is missing |

## Steps, one pull request each

### 1. Signal and existing-flow check (read only)

- Find the Added to Cart, Started Checkout and Placed Order metrics by name and source. Read recent events and the product fields they carry.
- Signal states: arriving, quiet, missing, unknown. A failed read is "unknown", never "missing".
- Recognise an existing cart flow by the event that starts it, never by its name. A flow started by checkout is a different flow.
- Show both on the Journey and Setup screens.
- **Done when:** a renamed cart flow is recognised, a checkout flow is not mistaken for one, and a store without the event sees Connect.

### 2. Design job

- New tenant-scoped tables for a journey flow and its messages, with RLS and pgTAP tests. Choose migration numbers at merge time.
- **Each email is its own design job.** Email 1 stays saved if Claude stops, and Continue only reopens the unfinished email. Reuse the lease, assets, quality checks and submissions; do not copy the engine.
- Continue works once the old lease has ended or been released. Handle the 3-attempt limit with a clear message.
- The email's product block uses the cart event's own fields, escaped, with a plain version when a field is missing. Preview with sample data.
- Register every new prompt in the admin prompt library (`features/admin-console/agents.ts` and `prompt-guides.ts`).
- **Done when:** stopping after email 1 and clicking Continue gives two emails and no duplicate.

### 3. Save in Klaviyo as a draft

- Add one typed client method with a fixed shape for this flow. Do not add `/api/flows` to the general write list.
- Order: claim, check again for an existing cart flow, create two templates, create the flow, record the ids. After a lost answer, look up by exact name before trying again.
- Clear messages for: write lock on, missing permission, busy, refused.
- Update `docs/KLAVIYO_WRITE_LOCK.md` with the new write.
- **Done when:** two quick clicks and a lost answer each leave exactly one draft flow.

### 4. Turn on, turn off, and the Smart Sending setting

- Owner click only, and only for a flow GROS made. Check for another live cart flow right before turning on, and stop if there is one.
- Read the status back from Klaviyo before showing Live.
- Add the email Smart Sending switch to brand settings. Changing it applies to new flows; say so on the screen.
- **Done when:** a second live cart flow blocks Turn on, and Off is confirmed by Klaviyo.

### 5. Real test

- On a test store with a test shopper: add to cart and leave (both emails arrive), add to cart then order (no further email), add to cart then start checkout (no further email).
- Check the product, link, unsubscribe and phone layout in a real inbox.

## Must be proved first

These come from Klaviyo's documentation or are assumptions; none has been tried from GROS.

1. Klaviyo's create-flow call accepts an event trigger, profile filters, waits and two emails together. Its overview shows an event flow with a wait and an email, but as a response.
2. The API can set how often a person may re-enter. If not, use a filter or leave the setting to the owner.
3. Reading a flow's full definition is available at the pinned API revision.
4. The Added to Cart event carries the product name, picture, price and link for this store. Fields differ by platform.
5. The list of flows an event starts includes draft flows, gives each flow's status, and has pages. If drafts are missing, every Turn on is refused ("no longer starts when…").
6. Setting the flow's status to live sets every email in it live; reading the flow right after the change gives the new status; a refused change leaves the flow as it was.
7. Klaviyo checks an email's own filter right before it is sent (FLOW-113): a test profile that never agreed gets nothing, one that agrees between two emails gets the second, and one that joins the list and agrees at once gets the first Welcome email.
8. A count of orders in a flow's filter includes the order that starts the flow (FLOW-114): a test profile's first order starts Thank you and not Second order, its second order the other way around.
9. The back in stock wait can be made through the API, and the email after it goes out when the product is back, not before (FLOW-114).
10. A flow with a text can be made in one request, its consent filter for texts works like the one for emails, a wait of minutes or of hours and minutes is kept, and the link from the store's event works inside a shortened link (FLOW-115): a test profile that agreed to emails only gets no text.
11. What quiet hours do to a flow with a text (FLOW-115). Klaviyo's help pages seem to say that a text due at night waits until the morning, that the person's next messages wait with it, and that the flow's filters are not looked at again. Try both in a test account: someone who orders while their text waits, and someone who never agreed to texts. GROS writes cart and checkout texts so that they are still fine to read after an order, but until this is proved, do not turn on a flow with texts for a real store. Also see whether Klaviyo adds its own information link to the text, which GROS leaves at Klaviyo's default.

Prove 5 to 11 in step 5, by turning one flow on and off in a test account. Prove 3 and 4 with reads in step 1. Prove 1 and 2 with one draft flow in a test account at the start of step 3, before building the rest of it.

## Owner approvals needed

- Reading real events of a named store (step 1).
- Releasing the Klaviyo write lock for the environment used (step 3). It covers every allowed write in that environment, not only this flow.
- Turning the flow on and sending the test emails (step 5).
