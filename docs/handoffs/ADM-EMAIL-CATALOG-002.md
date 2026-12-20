# Haiku labelling and the email profile (ADM-EMAIL-CATALOG-002)

## What changed

- **Label model.** The `label` purpose runs on `claude-haiku-5-5` whenever `ANTHROPIC_API_KEY` is set (`features/ai/setup.ts`). This covers inbox email and section labels, the admin email library, photo checks and the other label agents. `AI_LABEL_PROVIDER=gemini` (or `openai`) keeps the earlier provider; without the key nothing changes. Haiku is called without thinking at low effort unless an agent asks for more, is billed at $0.10/$0.50 per million tokens (five times that above 100,000 prompt tokens), and an answer from a dated snapshot of the model is accepted (`lib/providers/anthropic.ts`).
- **Email profile** (`features/admin-email-catalog/contracts.ts`): brand, industry, niche tags from broad to specific, niche, product types, audience, price point, campaign or flow, email type (adds product drop, engagement, replenishment, back in stock and other flow types), sequence role (teaser, launch, reminder, last chance, flow positions), season and exact occasion, angle, offer as shown, urgency, headline, button, tones, format, copy length, hero type, ordered sections in block-library words, mechanics, visual style, palette, background, typography, product count, design quality 1–5 with a note, up to three "use when" situations, summary, up to 15 keywords and confidence. Unknown words are dropped or fall back instead of failing the answer; labels saved by the first version still read.
- **Classifier prompt** `admin-email-catalog-classifier` version `2026-12-20.2` with its library entry and guide updated.
- **Ranked search** (`features/admin-email-catalog/recommend.ts`): a search finds emails sharing any word (with shop-talk synonyms such as drop → product drop, BFCM → Black Friday), then ranks by niche (most specific tag first), email type, stage, moment, mechanics and loose text, each part counted once, then design quality and confidence. The page shows why each email matches and has a Stage filter.
- **Migration** `20261220170000_admin_email_catalog_profile.sql`: labels up to 16,000 characters, search words include the new fields, an index on the stage.

## Evidence

- Unit tests: `features/ai/label-model.test.ts` (routing, request body, prices, snapshot answers), `features/admin-email-catalog/recommend.test.ts` (ranking, reasons, tie-break by quality, tolerant parsing, first-version labels), updated `worker.test.ts`. pgTAP: `admin_email_catalog.test.sql` checks the new search words (not run here: no Docker daemon).
- Sandbox check: Haiku profiled nine real designs from the owner's Figma files with this prompt. It identified product-drop teasers and launches, the Halloween sale code, BOGO, a plain-text founder teaser, an abandoned-checkout follow-up with its code, and rated a design with a visible merge tag 2/5.

## Follow-ups

- Use the same profile for inbox emails (today they keep the fixed CI-001 labels, now from Haiku) and for the client-facing reference picker.
- The hosted Figma import still needs `FIGMA_EMAIL_LIBRARY_TOKEN`.

## Live check (21 Dec 2026)

- After #957 the Admin prompts page shows the Labels tier on `claude-haiku-5-5` (Anthropic key present). Ten real designs were uploaded to the live Email library. Haiku answered all ten for about $0.001 each, but every answer failed on a quality note over 200 characters; #961 cuts over-long text instead of failing.
- After #961 all ten were profiled. Gaps fixed in #962: evergreen product spotlights were called product drops, named holidays got a broad season (a Father's Day guide as Mother's Day, a Halloween sale as autumn), and one use-when line copied the prompt's camera example.
- Ranked search on the live page: "skincare halloween sale" returns the Halloween sale first, then the Black Friday and July 4 sales, each with its match reasons.
- Bulk check: 395 designs exported from the owner's editable Figma files through the browser (no library token) and uploaded to the live Email library; 363 labelled before the platform's $0.50 daily AI cap stopped the rest (they resume after the cap resets). Flow emails with readable content (abandoned cart and checkout, welcome, post purchase) were labelled right. Main fault on prompt 2026-12-21.1: 101 of 363 were product_drop or launch, and only about 15 of those were real releases; designer flow codes in file names (WS, BA, PP, ACO) were ignored, so browse-abandonment and welcome emails were called campaigns. Prompt 2026-12-21.3 treats those codes as strong flow evidence on top of the #962 drop rules. Re-label every design after the merge.
