# COPY-STYLE-001: writing styles the owner picks in setup

- Status: review
- Branch: `claude/project-thread-je0h9y`
- Owner request (30 December 2026): owners have choice in designs but not in copywriting. Give them presets in onboarding, each with examples and a clear explanation of the kind of copy they get.
- Delivered: ten writing styles on the Words step. Each opens in a window with the same four emails (welcome, new product, offer, left in the cart), who it is good for, when to pick another, and what GROS always and never does. Brand, Voice shows the chosen style with a link to change it.
- Fixed on the way: the voice chosen in setup reached text emails and Brand book readers only. Claude, who writes the designed campaigns, the flows and the flow texts, never got it. It now does, as `writing_style`.
- The examples are for one made-up blanket shop, never sent to a writer, and promise no results.
- Storage: no migration. The chosen style is `brand_profiles.voice`; a voice that is exactly a style's `voice` text is that style. Never change a shipped `voice` text (`features/copy-styles/styles.ts`): stores that picked it would read as "My own words". Editing "Do" under Tone of voice does the same.
- Changed contracts: `Store.writingStyle` (only from an approved brand), `LetterBrief.style`, `brandWritingContext().writing_style`. Playbooks `client-claude-email-design`, `client-claude-flow-email`, `client-claude-flow-text` and the prompt `letter-writer` have new versions. The style wins over the measured founder voice; facts, offers and the owner's do's and don'ts win over the style.
- Existing stores: one that chose Plain, Warm or Funny, or wrote its own words, now gets that in designed emails and flows too. Emails already made do not change.
- Not verified: real copy from the live AI in each style.
- Known issues: the Figma worker tests fail in the cloud container for missing optional packages, as on `main`.
- Next: tone sliders on Brand, Voice (another task) come on top of the style and win where they differ.
- Owned paths: `features/copy-styles/`, the Words step in `features/onboarding/setup-choices.tsx`.
