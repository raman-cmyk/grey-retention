# IMG-REPEAT-001 — A background does not come back in every email

Date: 2026-12-30

- Status: review
- Branch: `claude/project-thread-b4afg7`
- Owned paths: `features/client-design/recent-pictures.ts` and its use in `engine.ts`, `brand-photos.ts` and `image-tool-policy.ts`
- Owner request: a rule so that GROS does not use the same images in backgrounds often. "Often" was not defined; ten emails is our choice.
- Rule: a background, scene or lifestyle picture rests for the store's next 10 emails (campaigns and flows together), for at most 60 days. Constants: `restEmails`, `restDays`.
- Not covered on purpose: product photos, logos, profile icons, the founder's portrait, small icons, dividers and plain textures.
- How a picture is recognised: the address of the store's photo, whatever its size, or its look (256 light-to-dark steps), which finds a copy that was uploaded again, resized or darkened.
- Where: `get_job.recent_scenes` tells Claude what the last emails showed; `list_brand_photos` lists rested photos first and marks the others with `used_emails_ago`; `preview_design` and `submit_design` give the check `repeated_picture` with the photos to use instead.
- Way through: with no rested photo and no Gemini backgrounds, only the picture of the last email is refused, and only when the store has another one. After two failed submits the email is taken as it is. The check is skipped when the owner's words ask for a picture, when the owner is changing a flow email, and for pictures of a version that already passed. A failed read never stops a design.
- Not caught: a cropped copy uploaded under a new name, a new generated scene that merely looks like an older one (Claude is only told to vary it), and two emails designed at the same moment.
- Emails already made are not changed. Popups are not part of this.
- Contract changes: new fields in the connector's answers only. Migrations: none. Prompts: `image_tool_policy`, sent with every job, also to jobs with an older playbook.
- Tests: `recent-pictures.test.ts`, `flow-submit.test.ts`. Not run with a real Claude or a real store.
- Also changed: `tests/e2e/sequence-cards.spec.ts` puts its card back before it starts. The test dev server restarts itself when its memory is nearly full; when that fell inside this test, the card stayed renamed and both retries failed (PR 1186, first Browser run).
