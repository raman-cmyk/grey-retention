# CAMP-PICTURE-001 — Change a picture from the chat in the Approve step

- Status: review
- Branch/worktree: `claude/project-thread-wsgum7`
- Owned paths: `features/email-replica/` (`campaign-pictures.ts`, `picture-swap.ts`, `picture-sheet.ts`, `own-reference.ts`, `draft-revision.ts`, the chat action and its screen)
- Owner request (30 Dec): "I dont like the last imag, see the competitors email, there is a person hplioding a jar in there" got "GROS could not prepare that change. Try a more specific message."
- Cause: the chat could only change words. It was never told which pictures the email has, and had no way to replace one. Any failed or slightly wrong AI answer also gave that same sentence, so it blamed his words. Which of the two happened in his message is not known: production was not read.
- Delivered: GROS works out which picture he means, looks at the email's pictures, the store's photos and the reference email, and shows the new photo with Apply changes. Nothing is saved before he applies it.
- Where the new photo comes from: the store's own photos (Brand page), and the reference email only when that email is the store's own (same brand name). Pictures of another brand only show GROS what he means.
- When no photo fits, GROS says what is missing and offers the closest one. It does not generate a new picture.
- Failures: one automatic second try, then a sentence that says it is not his message. Credits running out is said apart. One bad part in an answer no longer throws the whole answer away.
- Rule kept: a product's main photo stays with a link to that product. The check now ignores utm tags on Claude designs.
- Limits: background pictures behind text, pictures in sections he added himself and the footer logo cannot be changed here. At most 15 store photos are looked at, people first.
- Contract changes: `CampaignEdits.images` (optional). Migrations: none, edits are saved as one JSON value.
- Prompts: `reference-draft-revision` 2026-12-30.1, new `reference-picture-swap` 2026-12-30.1, both in the admin library.
- Tests: `campaign-pictures`, `picture-swap`, `draft-revision`, `draft-revision-action`, `campaign-checks`. Not tried with the live AI or a real store.
