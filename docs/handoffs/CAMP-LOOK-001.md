# CAMP-LOOK-001: text and designed emails look different

Status: review. Owner request, 30 December 2026: "Why is text based emails and design based emails not differentiated".

## Why it happened

Klaviyo lists a campaign without saying what kind of email it is. GROS showed every campaign that lives in Klaviyo as a designed email, with the same envelope.

## What it does

- List: a small word under the name, **Text** or **Design**, and its own icon (a page of lines, a picture).
- Calendar: the same icon, and the word in the small line.
- An email GROS has not read yet, or cannot tell, says **Email** with the envelope. GROS never guesses.
- Ask GROS says the same about these campaigns.

"Design", not "Designed": the list already has a stage with that name.

## How GROS knows

Every Klaviyo pull reads the templates of up to 24 emails it does not know yet, newest first (`features/klaviyo-mirror/looks.ts`, GET only, `templates:read`). `look.ts` decides from the HTML, without AI: words, links and a button with at most a logo and small icons is text; another picture, a picture behind the words or a big headline is a design. The answer is kept, so each sent email is read once. A draft is read again after a day, and once more after it was sent. An email that cannot be read keeps the answer it had and is tried three times at most. This runs after the pull is saved, for about 6 seconds at most. Emails GROS made keep their own kind.

Right after the release the newest emails are filled in by the first opening of Campaigns; older months follow with each later pull (hourly).

## Migration

`20261231235700_klaviyo_email_looks.sql`: table `klaviyo_email_looks`. Members read their own workspace, only the server writes.

## Contract changes

- `CampaignCard.formatUnknown`, `cardKind`, `cardIcon`.
- `campaignIcon.email_design` is a picture now, also in the sequence planner and the plan in a chat.
- `SyncDeps.looks` (optional).

## Checks

Unit tests for the rule and the reader, pgTAP `klaviyo_email_looks.test.sql`, browser journey `tests/e2e/campaign-looks.spec.ts`. Klaviyo was always a stand-in: **not tried on a real Klaviyo account**.
