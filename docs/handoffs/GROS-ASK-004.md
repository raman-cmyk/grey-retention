# GROS-ASK-004: GROS handles any campaign

Status: ready for review. Follows GROS-ASK-001, -002 and -003.

## What the owner asked (29 Dec 2026)

GROS must not have 5 or 7 kinds of campaign. The owner says what he wants, in
his own words, about anything. GROS works out whether it is a text or a
designed email, talks like a person, and asks the right questions for that
campaign.

## What changed

- **No list of kinds.** "Send an email" opens with one free question. The
  buttons (A sale, Gift cards, ...) are gone, from the prompt too. Only an idea
  GROS suggests itself (`next-ideas.ts`) still has an internal `topic`.
- **GROS plans the questions.** Its answer has `ask`: what it still wants to know
  for this email, in order and in its own words. `products`, `offer`,
  `audience` and `date` open the existing cards; `detail` is a question only
  this email needs, with quick answers. An answer to a `detail` goes to GROS,
  which plans again. Card presses use no AI. At most four details, and none twice.
- **What no email goes without** stays in code: what it says, who gets it, and a
  product when it is designed.
- **His yes stays needed.** A change GROS took from a question ("could we give
  10%?"), an answer he reopened, or a code that is gone stays open until he
  confirms it, whatever GROS plans next (`must`).
- **Another email after all** (`new_email`) drops everything of the old one.
- **Without GROS.** When GROS fails or he does not wait, "Choose it myself" uses
  his own words and the cards.
- **Designs** are searched with words GROS gives (`design_words`).
- **The text writer** works from any message. His own prices, percents, web and
  email addresses are kept; an address becomes a link and must be in the letter.
  A discount he words himself passes the copy check only within his max; over
  it, the chat says why.
- **Longer briefs:** 600 characters, was 300.

## Contracts

- `heardEmailSchema`: `topic` and `offer_question` removed; `new_email`, `ask`
  and `design_words` added; `message` may be longer and is cut, never refused.
- `messageOnly` now means "the brief is what he wants to say"; it may have products.
- `searchTopicDesigns` is now `searchLikeDesigns`.
- Prompts: `gros-assistant` 2026-12-29.7, `letter-writer` 2026-12-29.3, with guides.
- "Launch a sequence" shares the chat and keeps its own fixed questions.

## Migration

`20261231220000_campaign_setup_longer_brief.sql`: `save_campaign_setup` accepts a
brief of 600 characters. Nothing else in it changed.

## Not done, and limits

- Not tried with the live AI or a real Klaviyo account: all answers in tests and
  pictures are made up.
- A designed email still needs one to three products.
- At most two web or email addresses of his become links in a text email.
- When his message says one percent and he picks a code with another, GROS is
  told not to let that happen, but no code checks it.
