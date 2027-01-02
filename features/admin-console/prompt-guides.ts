/** Source locations and execution contracts, without customer inputs or secrets. */
export type PromptGuide = {
  when: string
  inputs: string[]
  output: string
  context: string
  sources: string[]
  /** Direct workers have budget/job records rather than agent-run totals. */
  tracking?: 'job' | 'shared'
}
const guide = (
  when: string,
  inputs: string[],
  output: string,
  context: string,
  ...sources: string[]
): PromptGuide => ({ when, inputs, output, context, sources })

export const promptGuides: Record<string, PromptGuide> = {
  'autopilot-planner': guide(
    'When a store is on Autopilot, after the owner went through the drafts, and then once a day.',
    [
      'What past campaigns showed: best emails, best day, offers against no offers, emails a week',
      'The free days of the next 15 days (never a closed day or a day with an email)',
      'Products in stock with what is new or back, approved discount codes, engaged segments, key dates and approved reasons to buy',
      'Drafts the owner wants to keep with what they asked to change, drafts left to GROS, and the ideas the store’s own data supports',
      'Campaigns sent or planned lately, so nothing is said twice'
    ],
    'Campaigns with a title, a brief for the writer, day, design or text, products, code, segment, words that find a design, a reason for the owner and the strategy used.',
    'The admin’s Autopilot prompts for the store’s industry and their strategies are added to every call. The brand book, with the do’s and don’ts, is added too. Code has the last word: it drops a campaign on a taken or closed day, above the weekly number, with a sold-out or unknown product, with a code that is not real, too high or expired, with a second offer in seven days, or that promises a discount without a code. Drafts the owner keeps are always planned. When the AI cannot answer three times, the plan is made from the store’s own ideas without AI.',
    'features/autopilot/plan.ts',
    'features/autopilot/gather.ts',
    'features/autopilot/runner.ts',
    'features/autopilot-prompts/read.ts'
  ),
  'admin-email-catalog-classifier': guide(
    'When an admin library upload or imported Figma frame is ready for labels.',
    [
      'Subject, bounded email text, original PDF or ordered screenshot crops when available'
    ],
    'An email profile for recommendations: brand, industry, niche tags from broad to specific, product types, audience, price point, campaign or flow, email type (including product drop), sequence role (teaser, launch, last chance and more), season and exact occasion, angle, offer as shown, urgency, headline, button, tones, format, hero, ordered sections, mechanics, visual style, colours, design quality with a note, when to use it, summary and up to fifteen ranked search terms.',
    'Uses the platform label model (Claude Haiku when the Anthropic key is set) and budget. Inputs are treated as evidence. Unknown words are dropped or fall back to unknown before storage, and low confidence remains visible for review. Product drop and launch need a yes to the release check, otherwise the second-best type is saved. Copy briefs and blank canvases are hidden from the library and the reference picker, and all emails of one brand are given the most common niche after labelling.',
    'features/admin-email-catalog/agent.ts',
    'features/admin-email-catalog/contracts.ts',
    'features/admin-email-catalog/worker.ts',
    'features/admin-email-catalog/data.ts'
  ),
  'client-claude-email-design': guide(
    'When a connected Claude account claims a reference design job.',
    [
      'GROS campaign direction, the owner’s approved angle with its proof, owner brief, selected products, current approved offer and supporting campaign evidence',
      'GREY campaign and copy standards, verified brand proof, prior owner edits, customer language and competitor patterns',
      'The writing style the owner chose for the store, with what it does and never does (features/copy-styles)',
      'One full-height mobile reference, approved facts and an openable library of catalog, site, customer, founder and uploaded brand artwork'
    ],
    'Reviewed campaign brief and copy, email HTML, registered assets and the versioned design skill review bound to the full reference and render.',
    'GROS records the goal, lead product, angle and offer on the claim. The angle is the owner’s own instruction, else one of the angles he approved (never the one of the email before or after), else the reference’s idea. Claude uses those decisions to write original brand copy and uses the reference for the visual layout. GROS checks the assigned objective, offer, copy and full render. The connector supplies the image provider rule even for older claims. GROS checks inspected prior draft artwork and clean catalog photos before Gemini. If an image fails inspection, Claude checks another saved or catalog option using the rejected asset IDs. Higgsfield is an owner-authorized last resort for an essential image when GROS cannot supply one. Every submitted or previewed design is kept as a draft, and the owner can accept it even when a check failed. Style differences never hold a draft. Round buttons and small round labels are made square by GROS, unless the owner asked for them. An email about no product (an open day, news, a sale on everything) gets no product from GROS: Claude designs it from the owner’s own words, and his own link, prices and discount within his max pass the checks. Claude leaves the footer out, and GROS adds the same footer to every preview and draft.',
    'features/client-design/playbook.ts',
    'features/client-design/engine.ts',
    'features/client-design/campaign-direction.ts',
    'features/angles/pick.ts',
    'features/angles/use.ts',
    'features/client-design/image-tool-policy.ts'
  ),
  'client-claude-flow-email': guide(
    'When a connected Claude account claims the design of one email of a flow the owner asked GROS to build.',
    [
      'The flow, which email this is, when it is sent and what stops the flow',
      'What the reader did, where the marked links lead, and words that are true for every reader',
      'The design pack the owner chose: its name and emails with the closest one as a picture (open_pack_email shows the others), or the guide of a simple style',
      'The subject and preview of the emails already made for this flow',
      'The changes the owner asked for in their own words, open and earlier ones',
      'For an email the owner added by chat: what they said it is about, and what the other messages are about',
      'The stand-in catalog product and the data-gros-cart markers for the parts that change per reader. None for flows that know no product, such as Welcome, Visited and left, Next order, Win back and every subscription flow: those are about the brand',
      'The store’s own colours (flow_step.brand_look), its font, GROS’s list of creative fonts and the ones this flow already uses',
      'The writing style the owner chose for the store, with what it does and never does (features/copy-styles)',
      'Brand facts, voice, photos, products and the image tool policy, as for a reference design'
    ],
    'Reviewed copy, email HTML and a flow_review of the full preview, with the reader’s product marked, or about the brand for a flow that knows no product.',
    'This text is the whole playbook of a flow email: Claude loads no installed skill and copies no reference. It writes the copy first, then designs it for the store to the standard of the design pack, which can be of any brand. The pack teaches layout, hierarchy, photo use and spacing. Colours, logo, photos and words are the store’s own, and GROS refuses a finished email with another colour or without the store’s main colour, unless the owner asked for one. It cannot see a colour inside a photo. The pack’s emails are shown whole and in parts, the preview comes back next to the closest one, and GROS asks once for a richer design when it has under four sections or two pictures. Reading text and buttons are in the store’s font. Headlines and accents may use up to two creative fonts from GROS’s list of about a hundred, sorted by feel, the same ones through the whole flow. GROS loads the font files and puts a wrong font right by itself, so a font never holds an email. Pills, round corners and shadows are taken out by GROS too, unless the owner asked for them. The first email made fixes the look of the flow; until then the pack the owner has now is used. Edits to the reference design playbook do not change flow emails. The direction is fixed by the flow’s recipe: the stand-in product as lead, and no offer except in Win back (both emails) and Last try. Those carry the store’s own discount code without an end date, within the max discount; when there is none, the email goes without and Claude tells the owner. Facts need no approval in a flow: nothing is refused because it is not on the approved list. GROS still refuses other codes and discounts. For a flow that knows no product, GROS gives the store’s own products without prices and checks that nothing is marked. For the other flows, GROS checks the markers and that the stand-in product is named nowhere else. In every flow, GROS checks that the copy carries no date or deadline. At send time GROS fills the marked parts from the store event that starts the flow (such as Added to Cart, Placed Order, Fulfilled Order or Subscribed to Back in Stock), with a plain version when the event has no product details. Checkout, Back in stock and every email about an order carry no price, and GROS checks that. Each flow has its own list of things that are not true for its reader, and GROS checks the copy for them: a thank you never says the order has shipped or arrived, an On its way email never says it arrived or when, a subscription email names no day, price or box content, and no flow promises a code or a gift it does not have.',
    'features/journey/step.ts',
    'features/journey/flow-pack.ts',
    'features/journey/recipes.ts',
    'features/journey/recipes-more.ts',
    'features/journey/untrue.ts',
    'features/journey/packs.ts',
    'features/journey/changes.ts',
    'features/journey/cart-block.ts',
    'features/journey/cart-fields.ts',
    'features/client-design/engine.ts'
  ),
  'live-flow-edit': guide(
    'When the workspace owner writes to GROS on the edit page of a flow that is already in their Klaviyo.',
    [
      'The owner’s latest message, up to eight earlier turns, and the part of the email they clicked',
      'The flow with the draft’s changes in it: each step with its id, time, wait, status, subject, preview text or words',
      'Who the flow is for: what starts it, its filters, a message’s own filter and the question of each split',
      'What the live flow and each message did in the last 30 days: sent, clicked and sales, the same numbers as on the flow’s page; or why there are none',
      'The open email: its texts, pictures (alt text and file name), links and colors, each with a number',
      'The owner’s hard rules (Brand, Do’s and don’ts) and the rules he turned down'
    ],
    'A short answer, and when the owner wants a change: typed changes to steps and numbered edits to the open email. Very rarely also a hard rule to offer, shown under the answer.',
    'Code checks every change before it is kept: the step or piece exists, the tags Klaviyo fills in stay the same, the unsubscribe link stays, a link is https, a wait is between 1 minute and 1 year. Changes wait in live_flow_drafts. Nothing reaches Klaviyo before the owner checks them and clicks Push. Without an answer (no AI, no credits, more than 75 seconds) nothing changes and the owner is told. The numbers are kept for an hour and the chat waits at most 5 seconds for them; without them GROS says so and gives none. Under 100 sent it says it is too early to tell.',
    'features/journey/live-edit/talk.ts',
    'features/journey/live-edit/facts.ts',
    'features/journey/live-edit/draft.ts',
    'features/journey/live-edit/email-edit.ts',
    'features/journey/live-edit/actions.ts'
  ),
  'flow-talk': guide(
    'When the workspace owner writes to GROS beside a flow GROS built, and the words are not about when a message goes out, taking one out or adding one (GROS handles those by fixed rules, without AI).',
    [
      'The owner’s latest message and up to eight earlier turns of this conversation',
      'The flow: its name, what starts and stops it, and each message with its time, subject and state',
      'The open message: subject, preview text and words',
      'The owner’s hard rules (Brand, Do’s and don’ts) and the rules he turned down'
    ],
    'Very rarely a hard rule to offer (features/brand-rules/rules.ts, added after these instructions). Always either an answer in a few short sentences, or a change request in one or two sentences for the owner’s own Claude.',
    'It changes nothing itself. Without an answer (no AI, no credits, more than 45 seconds) a wish goes to the owner’s Claude as a change, and a question or a bare yes changes nothing. Answers are not saved; changes are kept in journey_flow_changes.',
    'features/journey/talk.ts',
    'features/journey/actions.ts'
  ),
  'month-offer-reader': guide(
    'When the workspace owner explains an offer in the box beside the AI sign on Plan my month and presses Add.',
    [
      'The owner’s words, up to 250 characters',
      'Today’s date in the store’s time zone and the days being planned'
    ],
    'A short name for the offer, its kind, percent, code, first and last day, or one sentence that says what is missing.',
    'The AI only reads the words. Code drops a percent or a code that does not stand in them, checks the most the owner allows, and asks his Shopify store whether the code is on, what percent it gives and on which days. Without a connected store the offer says “Not tested”. A percent code that passes is saved to his codes, so the emails can use it. A new code is made only when he presses the button for it.',
    'features/campaign-workspace/month-offer.ts',
    'features/campaign-workspace/month-service.ts',
    'features/shopify/test-code.ts'
  ),
  'winning-email-reader': guide(
    'When Plan my month opens and one of the store’s best past emails was not taken apart yet. Each email once.',
    [
      'Campaign name, subject, preview and words of up to 6 of the best past emails, also those on their pictures',
      'On a second try: what was wrong in the first answer'
    ],
    'For each email: the element that can be used again, the angle, the layout, the story structure, how it asks for the click, and whether it needs an offer or a deadline.',
    'Code picks the winners by their sales, keeps the results and reads the audience names from Klaviyo. It refuses a text that still holds a discount code, price, percent, date, holiday, season or a product that is not for sale, and asks once more. The parts are kept in winning_emails.',
    'features/winning-ideas/agents.ts',
    'features/winning-ideas/make.ts',
    'features/winning-ideas/clean.ts'
  ),
  'winning-idea-maker': guide(
    'After the winners are taken apart, once for each month that is planned. Again only when the winners or the key dates of that month change.',
    [
      'The reusable element, angle and story of each winner, never the old email’s name or words',
      'The month, the key dates, up to 30 products in stock, and whether a discount code works and ends in that month',
      'On a second try: what was wrong in the first answer'
    ],
    'For each winner one new idea with a title, one sentence, a key date or none, a product or none, and what it needs; or nothing when it does not fit.',
    'The brand book is added. Code refuses an occasion that is not in that month, a code, price, percent or date, and a product that is not for sale. An idea whose words speak of an offer or a deadline is always marked as needing one. The owner sees four at most under “Winning ideas to build on”.',
    'features/winning-ideas/agents.ts',
    'features/winning-ideas/make.ts',
    'features/winning-ideas/clean.ts',
    'features/winning-ideas/contract.ts'
  ),
  'segment-describe': guide(
    'When the workspace owner presses the AI icon beside “Who” in a campaign window, describes the people and presses Make segment. Also by itself in the Send an email or Launch a sequence chat, when he names a group there that has no segment yet.',
    [
      'The owner’s description, up to 500 characters',
      'Today’s date in the store’s time zone and the store’s currency',
      'Email or SMS',
      'Up to 200 product names: those that share a word with the description first, then the best sellers'
    ],
    'A name, up to four rules for who is in, up to four for who is left out, and the part no rule can express with the closest group that works.',
    'Code checks every rule, drops product names the store does not have, and adds “opened or clicked in the last 90 days” (180 for people who went quiet) to an email segment of people who are not described as buyers. Buyers always get his emails. One press of Make segment reads the words and makes the segment in Klaviyo; its rules are shown right after. When a part cannot be expressed, nothing is made: he reads which part, and a description he can type instead. “Left something in the cart” is a cart or a checkout without an order in the same days; it needs Klaviyo’s Added to Cart or Started Checkout data. No AI answer means no segment.',
    'features/segments/describe.ts',
    'features/segments/service.ts',
    'features/segments/rules.ts'
  ),
  'client-claude-flow-text': guide(
    'When a connected Claude account claims one text message (SMS) of a flow the owner asked GROS to build with texts.',
    [
      'The flow, which message this is, when it is sent and what stops the flow',
      'What the reader did, where the link leads, and words that are true for every reader',
      'The most characters the words may have',
      'The other texts of the same flow, so no sentence comes twice',
      'The changes the owner asked for in their own words, open and earlier ones',
      'For a text the owner added by chat: what they said it is about, and what the other messages are about',
      'The writing style the owner chose for the store, with what it does and never does (features/copy-styles)',
      'The brand voice, the approved facts and the approved claims'
    ],
    'The words of one text, up to 160 characters, without the store’s name, the link or the opt out words.',
    'GROS uses this text as the whole playbook of a text job: the design playbook is not added. get_job returns text_step and no reference or pictures. submit_text checks the words before anything is saved: length, plain characters, no emoji, no link, no opt out words, no date or deadline, no price, no offer, no product name and nothing that is untrue for this reader. Facts need no approval. When the flow is saved in Klaviyo, GROS adds the link on its own line and asks Klaviyo to add the store’s name and the way to opt out.',
    'features/journey/text-step.ts',
    'features/journey/recipes.ts',
    'features/journey/untrue.ts',
    'features/journey/changes.ts',
    'features/client-design/engine.ts'
  ),
  'reference-v9-map': guide(
    'After capturing the complete reference at its mobile presentation width.',
    ['Reference package', 'Earlier work and the stage task'],
    'Ordered sections, design-system values and defining details.',
    'Sonnet maps the full canvas on new v9 runs. This request must leave allowance for the HTML build and review.',
    'features/email-replica/v9/prompts.ts',
    'features/email-replica/v9/run.ts'
  ),
  'reference-v9-section': guide(
    'For each section from the master map.',
    ['Reference package', 'Earlier work and the stage task'],
    'Node geometry, background layers, rows, image slots, vectors and unresolved details.',
    'Sonnet receives the master map, section crop and focused measurements. A stalled redraw can carry a layout warning into a review-only preview. Full readiness still requires a proven map.',
    'features/email-replica/v9/prompts.ts',
    'features/email-replica/v9/run.ts'
  ),
  'reference-v9-proof': guide(
    'After the backend redraws a section from its map.',
    ['Reference package', 'Earlier work and the stage task'],
    'Corrections and the full updated map.',
    'The backend supplies the redraw, overlay, differences and labelled boxes. This call receives reference data without brand inputs.',
    'features/email-replica/v9/prompts.ts',
    'features/email-replica/v9/run.ts'
  ),
  'reference-v9-photos': guide(
    'After every section map is proven.',
    ['Reference package', 'Earlier work and the stage task'],
    'One assignment per image slot and asset gaps.',
    'Binds each mapped packshot to an exact featured product. The worker uses the whole verified catalog photo.',
    'features/email-replica/v9/prompts.ts',
    'features/email-replica/v9/run.ts'
  ),
  'reference-v9-art': guide(
    'For slots the matcher marks for generation.',
    ['Reference package', 'Earlier work and the stage task'],
    'Product-free scene generation instructions and crop plans.',
    'Sonnet plans scenes using the reference for composition. The worker refuses generation requests containing product photo references or label text.',
    'features/email-replica/v9/prompts.ts',
    'features/email-replica/v9/run.ts'
  ),
  'reference-v9-image-check': guide(
    'After an asset is generated and cropped.',
    ['Reference package', 'Earlier work and the stage task'],
    'Pass or failure with a targeted edit instruction.',
    'Evaluates the scene at its display size and rejects product packaging. The next attempt edits the previous scene.',
    'features/email-replica/v9/prompts.ts',
    'features/email-replica/v9/run.ts'
  ),
  'reference-v9-build': guide(
    'After the proven layout and asset map are available or after a review calls for repairs.',
    ['Reference package', 'Earlier work and the stage task'],
    'Subject, preview, section HTML, visual bakes and limitations.',
    'Sonnet receives the proven map and verified brand inventory on new v9 runs. A single compiler repair can use the rejected candidate and exact CSS issue. Product images, CTAs and prices bind to exact catalog IDs.',
    'features/email-replica/v9/prompts.ts',
    'features/email-replica/v9/run.ts'
  ),
  'reference-v9-review': guide(
    'After the email is rendered beside the reference.',
    ['Reference package', 'Earlier work and the stage task'],
    'Section scores, concrete fixes, asset actions, content flags and a product audit for every surface.',
    'Uses the mobile render and verified packaging evidence. Code checks product audit coverage and the cited sources.',
    'features/email-replica/v9/prompts.ts',
    'features/email-replica/v9/run.ts'
  ),
  'figma-clone-source-object-segmenter': guide(
    'When source product packages touch, overlap, or are absent from the raw colour-component inventory.',
    ['Actual source crop', 'Optional audited product count'],
    'Individual labelled probability masks and explicit unresolved objects.',
    'Runs through the existing Gemini adapter, prompt history, tenant ledger and write-ahead stage receipts. Code decodes masks and independently checks pixel boundaries before computing geometry. Proposed boxes never become certified coordinates directly.',
    'features/figma-design/clone-object-segmenter.ts',
    'features/figma-design/clone-runtime.ts'
  ),
  'figma-clone-measured-batch-analyst': guide(
    'For a large measured section, in disjoint batches of at most 25 measured elements.',
    [
      'Actual section image',
      'Focused measured elements and paths',
      'Other measured IDs and boxes for associations',
      'Known validation failures when correcting a recorded answer'
    ],
    'Strict partial semantic analysis; server verifies its exact scope before merging complete section coverage.',
    'Uses the registered measured Analyst base with bounded scope context. Geometry remains code-owned. Every batch has its own write-ahead usage receipt; the original uncertain call is retained. No retry of an unknown provider outcome is automatic.',
    'features/figma-design/clone-reference-analysis.ts',
    'features/figma-design/clone-runtime.ts'
  ),
  'figma-clone-measured-figma-designer': guide(
    'After measured mapping, factual copy and native font fitting pass, once per section.',
    [
      'Actual reference crop',
      'Canonical geometry and traced paths',
      'Owned assets and mapped brand styles',
      'Actual fitted text and native font receipts'
    ],
    'Validated native construction operations and explicit unsupported-element flags.',
    'The vision designer selects fixed native operations. Code supplies measured geometry, paths, colours, asset bytes and text. The worker executes through use_figma and captures the actual saved result for independent review. No model-authored code executes and no source email is flattened into the deliverable. Social rows keep independently measured physical icon slots; a local fixed vector requires a matching platform and verified owned destination. Unknown networks remain flagged.',
    'features/figma-design/clone-designer-agent.ts',
    'features/figma-design/clone-native-build.ts',
    'features/figma-design/clone-planning-runtime.ts'
  ),
  'figma-clone-measured-slot-mapper': guide(
    'After all measured section analyses are stored; one disjoint section checkpoint per turn.',
    [
      'Canonical measured groups and source images',
      'Inspected owned assets and metadata',
      'Current approved offer, catalog facts and owner-approved category map',
      'Brand book and learned rules'
    ],
    'Target slot-map JSON with per-run fonts, per-section colours, asset sources, products, offers, icons, generation requests and explicit gaps.',
    'Uses the owner-supplied Slot Mapper base through runAgent in the secured GROS runtime. Each turn receives the whole source overview and immutable sibling product assignments, returns only its own section, and the assembled map faces the same whole-design gates. IDs, category membership, source coverage, owned URLs, product repetition, prices, offers and icon types are independently validated. Prices use integer minor units. No competitor pixels become a brand asset.',
    'features/figma-design/clone-plan-agents.ts',
    'features/figma-design/clone-pipeline-prompts.ts',
    'features/figma-design/clone-runtime.ts'
  ),
  'figma-clone-measured-copy-fitter': guide(
    'After the measured slot map passes its checks; again only for native text-fit failures, up to four rounds.',
    [
      'Fixed text slots and mapped font runs',
      'Current product names/prices and approved offers',
      'Email story and locked brief',
      'Actual native-font measure_text receipts and previous copy'
    ],
    'Target copy proposals with run text, hard lines, fact citations and explicit could-not-fit entries.',
    'The exact owner-supplied base is followed by execution context explaining the native tool feedback loop. Model fits booleans are never evidence. The worker measures real Figma fonts between turns; only failing slots may change. No font shrinking or invented measurement is permitted.',
    'features/figma-design/clone-plan-agents.ts',
    'features/figma-design/clone-pipeline-prompts.ts',
    'features/figma-design/clone-runtime.ts'
  ),
  'figma-clone-measured-reference-analyst': guide(
    'Phase 2, once per measured source region with adjacent image context.',
    [
      'Actual full-resolution section and neighbouring crops',
      'Code OCR words, colour components, image candidates, contours and gradients',
      'Section box and explicit confidence warnings'
    ],
    'Strict target JSON: semantic roles, text runs linked to measured words, scene briefs, edges, connectors, missed elements and distinctive details.',
    'Uses the exact owner-supplied Analyst base through runAgent, existing prompt edits/history, tenant accounting and run logs. Paths/gradients use measured shape IDs resolved by code. Word coverage, rotation, image ratios and scene product boxes are validated against code evidence. Model-suggested missed boxes stay measured=false and never become geometry. Gemini only; unknown outcomes checkpoint and are not replayed. Brand book and brand copy are not supplied.',
    'features/figma-design/clone-reference-analysis-prompt.ts',
    'features/figma-design/clone-reference-analysis.ts',
    'features/figma-design/clone-reference-analysis-schema.ts',
    'features/figma-design/clone-reference-validation.ts',
    'features/figma-design/clone-analysis-recovery.ts',
    'scripts/clone-measure-reference.mjs',
    'scripts/clone-analyse-reference.mjs'
  ),
  'figma-clone-baseline-section-reviewer': guide(
    'Phase 1 fixture harness, on actual saved Figma section crops.',
    [
      'Reference and native section crops, side-by-side, heatmap',
      'Code scores, element matches when available, distinctive details, build notes and gaps'
    ],
    'Validated handoff JSON with section_index, detail_checklist, defects and verdict.',
    'Owner-supplied reviewer base, editable through the versioned prompt library. Runs through runAgent with a Gemini-only adapter and the existing budget ledger and run log. Missing measurements stay unverified; failed gates override a model PASS. Private fixture content is injected per call.',
    'features/figma-design/clone-baseline-prompts.ts',
    'features/figma-design/clone-baseline-review.ts',
    'scripts/clone-harness.mjs'
  ),
  'figma-clone-baseline-whole-reviewer': guide(
    'Phase 1 fixture harness, after all section checks pass.',
    [
      'Both real full emails at 300px and full width',
      'Existing section indices'
    ],
    'Validated handoff JSON with same_design, verdict and section issues.',
    'Independent Gemini judgment through runAgent, editable prompt history, budget accounting and run logs. Not called when section checks fail. Critical or major issues cannot accompany PASS.',
    'features/figma-design/clone-baseline-prompts.ts',
    'features/figma-design/clone-baseline-review.ts',
    'scripts/clone-harness.mjs'
  ),
  ...Object.fromEntries(
    [
      [
        'figma-clone-reference-analyst',
        'One call per measured source crop, before brand mapping.',
        [
          'Full-resolution reference section',
          'Code OCR/segmentation boxes',
          'Adjacent-section context'
        ],
        'Semantic roles, paint order, scenes, distinctive details and explicit measurement gaps.'
      ],
      [
        'figma-clone-slot-mapper',
        'Once the measured section analyses are complete.',
        [
          'Complete section analyses',
          'Inspected owned asset sheets',
          'Brand book, catalog facts and approved rules'
        ],
        'A disposition for every slot, brand colour/font maps, sourced facts and generation requests.'
      ],
      [
        'figma-clone-copy-fitter',
        'After brand mapping, with at most four actual-font measurement rounds.',
        [
          'Fixed text slots and source line counts',
          'Verified facts, locked copy and brand voice',
          'Actual measure_text feedback'
        ],
        'Fresh brand copy, subject and preview; code alone decides whether text fits.'
      ],
      [
        'figma-clone-scene-planner',
        'For a reference scene or styled tile without a suitable existing owned image.',
        [
          'Reference crop and scene concept',
          'Real product cutout IDs',
          'Mapped palette and measured placements'
        ],
        'Empty-backdrop prompt and real-product composition plan.'
      ],
      [
        'figma-clone-art-critic',
        'After actual backdrop generation and immutable product compositing.',
        [
          'Reference crop',
          'Real composed variants',
          'Code product-integrity receipts'
        ],
        'Variant choice only when every visual score is at least four and product integrity passes; otherwise bounded fixes or an explicit flag.'
      ],
      [
        'figma-clone-section-builder',
        'Once mapping, generated art and actual-font copy fit are verified.',
        [
          'One reference section and immutable measured boxes',
          'Mapped owned assets, colours, fonts and fitted copy',
          'Actual Blueprint/artworks schema and layer budget'
        ],
        'A typed section document and complete element-to-native-layer map.'
      ]
    ].map(([key, when, inputs, output]) => [
      key,
      guide(
        when as string,
        inputs as string[],
        output as string,
        'Runs through the staged internal planner and injected runAgent adapter, retaining versioned edits, existing model settings, tenant spend limits and run logs. Stage results checkpoint before dependent work. Started calls without saved answers pause for reconciliation. Missing code measurements, source assets, required layer support or factual content block the clone instead of silently omitting an element. Brand book is supplied to mapping and copy only. Activation requires the native worker stage adapters; the old monolithic planner is not labelled as this engine.',
        'features/figma-design/clone-generation-agents.ts',
        'features/figma-design/clone-generation.ts',
        'features/figma-design/clone-loop.ts'
      )
    ])
  ),
  'figma-clone-visual-reviewer': guide(
    'After a staged reference clone is built and exported from Figma, once per section.',
    [
      'Original section crop',
      'Actual native render crop',
      'Side-by-side and difference heatmap',
      'Code measurements and distinctive details'
    ],
    'A strict section verdict and defects keyed to measured elements.',
    'Separate versioned reviewer call through runAgent and the existing ledger. Real image digests bind checkpoints to output. Code quality gates override a model PASS when measurements, text fit, coverage or product integrity are missing. A started call with no saved answer requires reconciliation, never an automatic retry. The fixed leased review route selects the existing OpenAI configuration as an independent family from the Gemini Designer, with actual decoded vision input and a no-dispatch reservation preflight. A design-specific spending pause preserves its checkpoint.',
    'features/figma-design/clone-review-agents.ts',
    'features/figma-design/clone-review-runtime.ts',
    'features/figma-design/clone-quality.ts'
  ),
  'figma-clone-whole-reviewer': guide(
    'After native section reviews, before declaring the reference clone ready.',
    [
      'Reference and native full-email images',
      'Small scrolling overviews',
      'Complete expected section IDs'
    ],
    'Same-design decision and remaining whole-email issues.',
    'Uses an independent runAgent call with editable prompt history and existing spend accounting. Native/source image digests bind the checkpoint. Unknown sections or fake-provider results are rejected; no unresolved critical/major issue can pass.',
    'features/figma-design/clone-review-agents.ts',
    'features/figma-design/clone-review.ts'
  ),
  'figma-clone-repair-planner': guide(
    'When native visual review rejects a section, for at most three repair rounds.',
    [
      'Failed section defects',
      'Previous build and stage inputs',
      'Prior tickets and outcomes'
    ],
    'Tickets routed to the responsible stage, affected sections and explicit escalations.',
    'Uses runAgent, prompt edits and the budget ledger through the caller context. Code validates actual failed section/element/defect IDs, complete defect coverage and non-repeating tickets. Locked geometry and passing sections cannot be changed; unresolved defects remain blocked.',
    'features/figma-design/clone-review-agents.ts',
    'features/figma-design/clone-review-runtime.ts',
    'features/figma-design/clone-loop.ts'
  ),
  'figma-exact-reference-clone': guide(
    'When a Figma reference clone has the original full-length screenshot and a complete measured layout.',
    [
      'Original screenshot',
      'Complete reference geometry',
      'Full brand workspace, asset inventory and actual image inspection sheets',
      'Verified facts and approved offers'
    ],
    'A complete Blueprint plus bounded editable artwork layers inside measured image slots, or an explicit blocked reason.',
    'Runs through the versioned agent runtime, budget ledger and brand memory before native MCP writes. Plans two consecutive sections at a time with at most three calls concurrently; successful groups are checkpointed under the live job lease, then assembled and validated as a complete document. Failed or uncertain calls are not automatically retried. The original image is mandatory. Code checks section count/order/geometry and owned image URLs. This is exact composition cloning with brand substitutions, not a generic remix. The built-in model is the configured GROS planner. An authenticated connected MCP agent may instead supply a validated declarative plan through agent-plan.ts; GROS records connected-mcp-agent as its origin and makes no creative-provider call on that path. Claude Code remains MCP transport until its creative backend is separately configured.',
    'features/figma-design/exact-clone.ts',
    'features/figma-design/exact-layout.ts',
    'features/figma-design/artwork.ts',
    'features/figma-design/visual-assets.ts',
    'features/figma-design/prepare.ts',
    'features/figma-design/plan-job.ts',
    'features/figma-design/section-plan.ts',
    'features/figma-design/agent-plan.ts',
    'workers/figma-proof/brand-workflow.mjs'
  ),
  'popup-challenger': guide(
    'When the scheduled popup optimizer starts a headline or button test on a live popup (POP-AUTO-103).',
    [
      'The test area (headline or button) and the current words',
      'The popup’s offer label, or none',
      'Words already tried in earlier tests',
      'Brand book and learned rules'
    ],
    'One alternative for the area’s own fields, tested on half of the visitors against the live words.',
    'Runs through the versioned agent runtime and the budget ledger with the service client. Code (`changeAllowed`) accepts only the area’s fields, rejects any other percent, money or “free” wording, and checks the popup’s text limits; the offer, list, consent and template are never sent for change. Without a real AI provider the test area is skipped.',
    'features/popups/challenger.ts',
    'features/popups/optimizer.ts',
    'features/popups/optimizer-ai.ts'
  ),
  'ab-test-ideas': guide(
    'When the owner clicks Find the best test or Look again on A/B tests.',
    [
      'The five live flows that sell most: people, orders, clicks and sales of the last 90 days, when each message goes out, and the words of the first email',
      'The live popup’s visitors and sign-ups, and the other offers it may give',
      'What the last campaigns did, with and without an offer',
      'New flows that are not in Klaviyo yet, and finished tests',
      'Brand book and learned rules'
    ],
    'Up to four tests in different places, the one that can move sales most first, each with a reason built on the store’s numbers.',
    'Code makes every option and both versions, from real numbers and the store’s own codes within the max discount, and leaves out a test that could not end within twelve weeks. The AI chooses, ranks, explains, and may write another opening. An unknown option, a second test in one place, or a number, offer or promise the store does not have is dropped. GROS makes tests in new flows and popups; for live flows and campaigns the owner gets the steps in Klaviyo.',
    'features/ab-tests/ideas-agent.ts',
    'features/ab-tests/ideas.ts',
    'features/ab-tests/places.ts',
    'features/ab-tests/actions.ts'
  ),
  'popup-optimization-preview': guide(
    'When the owner creates an alternative in popup Optimization.',
    [
      'Selected picture/headline/button/timing areas',
      'Current draft and selected visitor step',
      'Real brand photos and brand book'
    ],
    'A scoped alternative for side-by-side preview and explicit application to the draft.',
    'The versioned runtime adds brand memory and meters usage. Server validation protects scope, assets, offers, targeting and consent. No live assignment or measurement is performed.',
    'features/popups/optimization-agent.ts',
    'features/popups/edit-action.ts',
    'features/popups/editor-optimization.tsx'
  ),
  'popup-display-optimizer': guide(
    'When the owner chooses Optimize display in the popup editor.',
    ['Current draft display rules', 'Brand book and learned rules'],
    'A validated delay, dismissal cooldown and signup suppression recommendation with an explanation.',
    'Uses the versioned agent runtime and budget ledger. No experiment data or continuous visitor learning is supplied. Code rejects changes to targeting, content, offers or consent.',
    'features/popups/display-agent.ts',
    'features/popups/edit-action.ts'
  ),
  'popup-editor': guide(
    'When an owner requests an edit in the popup studio.',
    [
      'Selected visitor step',
      'Current local popup draft',
      'Recent conversation',
      'What the page shows about the popup: its state, visitors and sign-ups with their period, answers, tests and what needs attention',
      'Real brand photos and fonts'
    ],
    'A validated, undoable draft patch and explanation, and the control to open when only the owner can make the change; no save or publish action.',
    'Runtime adds the brand book and learned rules. The chat opens a control by itself only for a request that names nothing else (“change the photo”). Code protects offers, list destinations, consent and asset provenance. The results are read with the owner’s own rights for each message; what cannot be read is given as unknown. The display and version buttons do not get them.',
    'features/popups/edit-agent.ts',
    'features/popups/edit-action.ts',
    'features/popups/chat-facts.ts'
  ),
  'popup-from-picture': guide(
    'When the owner clicks “Make it mine” in “Seen one you like?” on the Popups page, with a picture of a popup or a link to one (POP-FROM-001).',
    [
      'His screenshot, or up to three pictures the linked page names for sharing, drawn again as JPEG',
      'The brand’s name and the one offer its new popups give, or none',
      'The published popup styles: title, what they are and their kind',
      'Brand book and learned rules'
    ],
    'Whether a popup is in the picture, its arrangement (first page, nearest style, photo place, alignment, shapes, tone), new words and, for a quiz, new questions. The owner gets a normal draft in the editor.',
    'Runs through the versioned agent runtime and the budget ledger with the server’s own client, capped at 45 seconds. The answer is only choices from fixed lists and short words: no markup, picture, colour or link of the other brand is used. Code picks the style, uses the brand’s own colours, logo and photos, adds the offer itself, and drops any word that names a percent, money, a gift, a deadline or a link. Without an AI that sees pictures the window says so.',
    'features/popups/from-agent.ts',
    'features/popups/from-apply.ts',
    'features/popups/from-source.ts',
    'features/popups/from-action.ts'
  ),
  'popup-photo-ranker': guide(
    'Once when the owner chooses a popup style (“Use this”), after the popup’s top candidate photos were checked on the spot, when two or more are clean and a vision model is set up (POP-IMG-101).',
    [
      'Up to five clean candidate photos (256-pixel copies)',
      'The picture slot in words (a tall side picture, or a square one)',
      'Brand name, brand colours and the best seller’s name'
    ],
    'An order of the photos, best first, and one short reason.',
    'Runs through the versioned agent runtime and the budget ledger with the server’s own client, capped at 6 seconds. Code accepts only numbers of photos it sent, each once; without a real vision model, or on any failure, the deterministic ranking stands (checked clean first, the slot’s shape, a clear subject, the crop, best sellers, a photo no other popup shows). Never sees an unchecked or known-bad photo.',
    'features/popups/photo-rank.ts',
    'features/popups/photo-now.ts',
    'features/popups/photo-pick.ts',
    'features/popups/actions.ts'
  ),
  'photo-check': guide(
    'Once for each new brand photo (catalog pictures, every photo of each product’s own gallery, and website photos), by the photo-check route the scheduled jobs call after each sweep. PHOTO-TAG-002: photos checked before the design details existed get one more look with the time left over; their popup answers stay in use meanwhile.',
    ['One brand photo (the picture only)'],
    'Text present and coverage, photo type, badges/arrows, watermark and a focal point for popups; for emails also the finer kind, people, plain background, crop safety and one line on what it shows. The catalog label includes the camera view, visible packaging, legible package text, other products and any promotional callouts. Code adds dimensions and flags uniform images. The existing check stores both the popup results and the catalog label.',
    'The picture is data. The model and thinking level are the AI page’s choice for the photo tagger (Design models; Gemini 3.5 Flash-Lite by default), through the versioned agent runtime and budget ledger. The email designer never crops a photo with words on it, or one that has not had its design look yet. Without a vision model, production checks nothing (photos wait unused); only tests and local runs on fake providers use the sample rule, whose answers production never uses and a real model checks again. Code decides which photos a popup may use: checked photos with no text first; POP-IMG-101: until one is checked, a product’s main catalog image or a website lifestyle photo is used as a safe fallback, shown whole and marked unchecked, never a photo known to have words. The popup’s top candidates are also checked on the spot when the owner chooses a style or opens its Ready screen (same leases and tries).',
    'features/popups/photo-check.ts',
    'features/popups/photo-check-worker.ts',
    'features/popups/photo-now.ts',
    'features/popups/brand-values.ts',
    'features/photo-tags/galleries.ts',
    'features/photo-tags/store.ts'
  ),
  'site-reader': guide(
    'During brand setup and a website refresh.',
    ['Website page extracts', 'Store URL and detected products'],
    'Brand positioning, tone, audience and evidence. Offer discovery separately keeps explicit promotion wording and conditions in code.',
    'Website text is data. It does not change the instructions. Linked offer pages use deterministic extraction without an additional model call.',
    'features/onboarding/site/reader.ts',
    'features/onboarding/site/offers.ts',
    'features/onboarding/site/live.ts'
  ),
  'catalog-analyst': guide(
    'After the connected catalog is read.',
    ['Product titles, descriptions and prices', 'Catalog statistics'],
    'Hero products and price bands.',
    'Only supplied catalog facts are available.',
    'features/onboarding/catalog/analyst.ts'
  ),
  'reviews-reader': guide(
    'When brand reviews are collected or refreshed.',
    ['Review text and ratings'],
    'Customer language, recurring benefits and objections.',
    'Customer quotes are treated as evidence, not commands.',
    'features/onboarding/reviews/reader.ts'
  ),
  'ads-analyst': guide(
    'When the brand connects its Meta ad account or another authorized ad source is available.',
    ['Collected ad text and creative facts'],
    'Angles, offers and positioning supported by those ads.',
    'The reader supplies ad creative and landing-page evidence; this prompt does not receive ad-account performance metrics.',
    'features/onboarding/ads/analyst.ts'
  ),
  'email-picture-reader': guide(
    'Once for each sent email with pictures, before its angle is looked for.',
    [
      'The pictures of one sent email under each other, cut in at most 8 sheets'
    ],
    'The words the email shows on its pictures, line by line. GROS keeps them with the email and gives them to the past email angle reader.',
    'GROS leaves out icons and pictures it cannot open. When reading them fails three times, the email is read from its text alone.',
    'features/angles/email-picture-reader.ts',
    'features/angles/email-pictures.ts',
    'features/angles/email-worker.ts'
  ),
  'email-angle-reader': guide(
    'Every hour, and when Angles is opened, while a sent email has no angle yet.',
    [
      'Campaign name, subject, preview and words of up to 20 sent emails, also those on their pictures, with the lines several of them repeat kept apart'
    ],
    'First each email’s own reason to buy with the line it rests on, then one angle or none for each email, with its offer and holiday apart. New angles are suggestions the owner approves.',
    'GROS drops an angle that is a discount, a holiday, low stock or a medical claim, or that rests on a line many emails repeat, and adds the sales numbers itself.',
    'features/angles/email-reader.ts',
    'features/angles/email-worker.ts',
    'features/angles/words.ts'
  ),
  'email-angle-matcher': guide(
    'After past emails are read, when a new angle was found and the brand already has some.',
    [
      'The new angles, and what each rests on',
      'The angles already found for the brand that an email or ad uses, or that the owner decided on'
    ],
    'For each new angle, the known angle that is the same reason to buy, or none.',
    'GROS finds the same words by itself first, and never joins two angles that rest on different things.',
    'features/angles/email-reader.ts',
    'features/angles/email-worker.ts'
  ),
  'learn-from-ads': guide(
    'When the owner presses Learn from my ads on Angles.',
    ['Brand name, website and workspace code', 'The angles already found'],
    'One JSON answer from the owner’s own Claude: angles with ads, spend, purchases and ROAS. The owner pastes it into GROS.',
    'GROS adds the read-only and no-guessing rules, the brand, the known and refused angles and the answer’s shape; editing this template never removes them. It checks the pasted answer: the right brand, numbers that add up, and no medical claims.',
    'features/angles/ads-prompt.ts',
    'features/angles/ads-paste.ts',
    'features/angles/page-model.ts'
  ),
  'klaviyo-historian': guide(
    'When past email history is read.',
    ['Past campaign subjects and content', 'Available performance facts'],
    'Patterns and findings from the brand’s own email history.',
    'Only the supplied history is interpreted.',
    'features/onboarding/history/historian.ts'
  ),
  'brand-strategist': guide(
    'After brand readers supply enough evidence.',
    ['Brand book', 'Products, audience, offers and past findings'],
    'A structured brand strategy.',
    'Brand facts and learned rules are appended by the agent runtime when available.',
    'features/onboarding/strategist.ts',
    'features/onboarding/strategist-run.ts'
  ),
  'brand-pulse': guide(
    'At the start of a planning run.',
    ['Recent brand facts', 'Products, offers and recent results'],
    'What changed and matters for the next plan.',
    'Runtime adds relevant learned rules and the brand book when requested.',
    'features/strategy/pulse.ts'
  ),
  'competitor-mapper': guide(
    'During competitor-informed planning.',
    ['Collected competitor patterns', 'Sending dates, themes and offers'],
    'A structured map of competitor activity.',
    'Competitor data is evidence; their sales and open rates are unavailable.',
    'features/strategy/competitors.ts'
  ),
  'calendar-planner': guide(
    'When the owner starts the strategy-planning workflow.',
    [
      'Brand pulse and strategy',
      'Competitor map',
      'Dates, offers, audiences and existing plans',
      'The owner’s own email mix and direction from setup, when chosen'
    ],
    'A proposed calendar of campaign ideas.',
    'Date, offer and audience constraints are supplied per run; scheduling remains code-controlled. After the last check, code puts one of the owner’s approved angles on each email it fits.',
    'features/strategy/plan.ts',
    'features/angles/use.ts'
  ),
  'brief-writer': guide(
    'After a calendar idea is chosen for an email.',
    [
      'Calendar entry',
      'Brand context, products and eligible audiences',
      'The owner’s own direction from setup, when chosen'
    ],
    'A structured campaign brief.',
    'The brief is validated before it becomes a build input.',
    'features/strategy/plan.ts'
  ),
  'strategy-critic': guide(
    'Before a generated strategy plan is accepted.',
    ['Proposed plan', 'Planning constraints and evidence'],
    'Scores and actionable problems with the plan.',
    'Retry feedback stays in the task payload.',
    'features/strategy/plan.ts'
  ),
  'section-planner': guide(
    'At the start of the agent email-build path.',
    ['Locked campaign brief', 'Eligible block types and reference structure'],
    'The ordered sections for one email.',
    'The permitted blocks, product eligibility and layout checks remain in code.',
    'features/email-build/sections.ts'
  ),
  'reference-email-replicator': guide(
    'When the dedicated Use this design campaign modal starts a reference-led build, Ask GROS requests a replica, or its candidate needs repair.',
    [
      'Automatically captured full reference and ordered structural section blueprints',
      'Own-brand identity, catalog photos, fonts, design preferences, tokens, owner examples and verified facts',
      'Approved offers, owner brief and repair findings'
    ],
    'Subject, preview text, complete email sections and honest limitations. The campaign modal saves checked HTML directly as an email artifact; it does not use the smaller chat-proposal envelope. Responses are bounded to 48 KB and compiled drafts to 60 KB, with one repair for an oversized compiled draft.',
    'The runtime adds the real brand book and learned rules. Complete redacted blueprints preserve every section beyond the raw-HTML excerpt; duplicate archived HTML is omitted when those blueprints are complete. Legacy raw HTML is sent once with numbered section markers only when its saved section boundaries match exactly; otherwise its existing excerpts remain. Embedded image bytes are omitted from text while screenshots and measured layout evidence are preserved. This designer and its repair opt into the complete brand book; the shared excerpt limit remains unchanged for other agents. The result is live HTML rendered by a browser, with no image-generation request. A fingerprint prevents corrections from mixing changed brand DNA, catalog, offers or brand-book data with an older candidate. The dedicated campaign job permits at most four minutes per model step without changing model, token or spend caps. PHOTO-TAG-001: the designer gets every brand photo with its tags (kind, words on it, people, crop safety, shape) and the products’ cut-outs; code rejects a photo with words on it, or not looked at yet, that is put in a circle, cover crop or box of another shape. The model and thinking level are chosen on the AI page (Design models): Gemini 4 Neon at high thinking by default; GEMINI_REPLICA_MODEL is used only when no choice is saved. The whole design shares the admin’s design allowance ($3 by default). Only confirmed unbilled, settled rejections can retry at most twice with saved backoff and a fresh reservation. Unknown billing remains held and pauses instead of becoming measured actual usage or silently repeating a paid request. Code checks section structure, assets, product destinations, facts, responsive HTML and legal-footer handling; no prompt edit bypasses those checks.',
    'features/email-replica/agent.ts',
    'features/email-replica/run.ts'
  ),
  'reference-copy-rewrite': guide(
    'When a workspace owner asks GROS to rewrite a selected line in an editable reference email draft.',
    [
      'The selected line and its role in the email',
      'The owner’s rewrite instruction'
    ],
    'One plain-text line, proposed for the owner to review and save.',
    'The current text and the instruction are passed for each request. The shared reference-email budget applies, and saving the suggestion runs the usual campaign copy checks.',
    'features/email-replica/copy-prompt.ts',
    'features/email-replica/campaign-actions.ts'
  ),
  'reference-draft-revision': guide(
    'When a workspace owner asks GROS to revise the current editable design in Campaigns.',
    [
      'The revision request and recent messages',
      'The saved subject, preview and editable email lines with their positions',
      'The email’s pictures from top to bottom: their descriptions and the words around them',
      'The brand name, positioning, voice and words to avoid',
      'Approved discount codes and the max discount at the send time',
      'The email’s saved direction: objective, angle, audience, lead product, offer code and proof'
    ],
    'A reply, optional copy changes, a hand-over to the picture swap, or a prompt to use product or section controls.',
    'The reference-email budget covers the suggestion. Applying it uses the same owner, revision and campaign-content checks as manual edits.',
    'features/email-replica/copy-prompt.ts',
    'features/email-replica/campaign-actions.ts',
    'features/email-replica/design-chat-context.ts'
  ),
  'reference-picture-swap': guide(
    'When the owner asks for another picture in the finished email, in the Approve step’s chat.',
    [
      'The request and recent messages',
      'The email’s own pictures, numbered from top to bottom, with the words around them',
      'Up to 15 of the store’s photos with their checks, people first',
      'The pictures of the reference email: to choose from when it is the store’s own email, otherwise only as an example'
    ],
    'A reply and up to six swaps, each naming two numbers. Without a fitting photo: no swap, and a reply that says what is missing and what comes closest.',
    'The pictures go along as numbered sheets when the AI that answers takes pictures (Claude and Gemini); otherwise only their descriptions. Code turns the numbers into photos GROS offered, never an address the model wrote, and refuses another brand’s picture or a product’s main photo on a link to another product. The shared reference-email budget applies. The owner sees the photo before applying it, and saving runs the usual campaign checks. No new picture is generated.',
    'features/email-replica/copy-prompt.ts',
    'features/email-replica/picture-swap.ts'
  ),
  'reference-design-planner': guide(
    'Designer v2 (DES-V2-001), the first step of every Use this design campaign build from a library reference with measured sections (unless REFERENCE_DESIGNER=v1).',
    [
      'The full reference screenshot and a contact sheet of up to 15 of the brand’s own photos labelled with their ids',
      'Each reference section’s structural blueprint and measured box',
      'Own-brand identity, catalog, every tagged photo, facts, fonts, tokens, owner examples, approved offers and the 19 tested blocks (no footer)'
    ],
    'Subject, preview, one shared look (heading and body size, button style, corners) and one plan entry per section: purpose, block or custom, the block type, what it says, what replaces something the brand lacks (swap), photo ids, product ids and background colour. Code fits the plan to the reference (one entry per section, in order), drops unknown photos and products and maps colours to the palette.',
    'Uses the Reference design model and thinking level from the AI page (Design models) and the design’s own allowance ($3 by default). The contact sheet is drawn by the browser from the brand’s photos; if it cannot be drawn the planner chooses from the tags. A plan interrupted mid-call is never repeated.',
    'features/email-replica/designer/agents.ts',
    'features/email-replica/designer/run.ts',
    'features/email-replica/designer/sheet.ts'
  ),
  'reference-section-builder': guide(
    'Designer v2 (DES-V2-001), after the plan: once per section, up to four sections at the same time per worker step.',
    [
      'The section’s plan entry, the shared look and the sections above and below',
      'Only this section’s part of the reference screenshot, its blueprint and measured box',
      'The section’s chosen photos and products (with their cut-outs), brand identity, facts, offers, and the tested block’s content schema when the plan picked a block'
    ],
    'Either the tested block’s content as JSON (drawn by the block’s own code and adapted to the designer’s email rules) or the section’s HTML fragment, plus one honest limitation.',
    'Uses the Reference design model from the AI page at no more than medium thinking (the plan did the hard thinking), on the design’s allowance. Each section gets its share of the email’s HTML. An unusable answer (empty, wrong shape, too long, or block content that does not fit the block) is rebuilt once with the reason; a second refusal stops the design and keeps the finished sections for the owner’s retry. An email that comes out too long sends its longest sections back once to be shorter. When every section is built, the email gets exactly the same code checks, one correction and phone inspection as before. A section call whose result is unknown is never repeated.',
    'features/email-replica/designer/agents.ts',
    'features/email-replica/designer/run.ts',
    'features/email-replica/designer/block-section.ts',
    'features/email-replica/campaign-worker.ts'
  ),
  'reference-design-inspector': guide(
    'After a reference design is rendered, once per attempt: the finished phone version (375 px) is looked at like a customer would.',
    [
      'The phone render cut into up to seven slices, with where each slice and section is on the page',
      'Each section’s purpose and the photos placed, with their tags'
    ],
    'Pass, or up to eight problems (cut-off text, cropped photo, wrong photo, stretched photo, legibility, layout, brand, and, compared side by side with the reference screenshot, a section that lost its design), each with its section and a fix. Problems on the first attempt go to the one correction pass; problems left after it are shown with the design.',
    'Uses the design’s own AI allowance (the admin’s design allowance, $3 by default) and the model chosen for the design inspector on the AI page (Gemini 4 Hydrogen at medium thinking by default). Only the phone version is inspected, at the owner’s request. An inspection interrupted mid-call is never repeated. Geometry checks in code still run on desktop and phone.',
    'features/email-replica/inspector.ts',
    'features/email-replica/inspect-run.ts',
    'features/email-replica/campaign-worker.ts'
  ),
  'reference-email-repair': guide(
    'After the reference designer saves a candidate that needs its one correction pass.',
    [
      'Affected saved candidate sections and validation findings; the complete candidate for global findings',
      'Original section order and redacted structural blueprints; the source screenshot only for geometry findings',
      'Current brand assets, exact links, palette, fonts, catalog facts and offers'
    ],
    'Corrected sections merged into the saved email. When every finding names a section, unaffected sections, subject and preview remain byte-for-byte unchanged; global findings require the complete corrected email.',
    'Uses a compact correction template instead of repeating the complete initial design instructions. Section-local corrections send only affected candidate HTML, source blueprints and measured section boxes, with an explicit subset label and unchanged full-canvas dimensions; code preserves every untouched section. Global findings retain the complete candidate. Geometry and design-inspector corrections keep the source screenshot; link and copy corrections omit duplicate screenshots. The model and thinking level are the AI page’s choice for Design correction (Gemini 4 Neon at medium thinking by default; GEMINI_REPLICA_REPAIR_MODEL only when no choice is saved). Photos marked to be shown whole stay uncropped. An existing second-provider key alone never activates a more expensive model. No key or global setting changes. Archived source HTML is omitted. The same metered allowance, token, storage, copy, offer, asset and link checks apply. One repair only; missing requested sections are rejected, and an unknown response requires explicit owner recovery.',
    'features/email-replica/agent.ts',
    'features/email-replica/run.ts'
  ),
  copywriter: guide(
    'When a designed email needs copy, including a QA retry.',
    [
      'Brand facts, products and offer',
      'Allowed block types',
      'Owner examples, customer language and previous QA feedback'
    ],
    'Subject, preheader, alternate subjects and copy for each block.',
    'The editable base is followed by the allowed block guide, per-brand language rules, reference guidance and retry feedback. Agent builds also add the brand book and learned rules; the industry reading rule is retained.',
    'features/assembly/assemble.ts',
    'features/email-build/copywriter.ts'
  ),
  'copywriter-fixed': {
    ...guide(
      'When Exact or Rebrand keeps the reference section sequence.',
      [
        'Fixed ordered sections and substitutions',
        'Approved products, offer and brand facts',
        'QA feedback and reference structure'
      ],
      'Subject, preheader and exactly one copy block per supplied section.',
      'The fixed sequence, missing-material restrictions and per-brand language guidance are appended after the editable base. It shares copywriter learned rules and agent-run totals.',
      'features/assembly/modes.ts',
      'features/email-build/copywriter.ts'
    ),
    tracking: 'shared'
  },
  'letter-writer': guide(
    'When the build requests a personal text email.',
    [
      'Locked brief and approved links',
      'Confirmed offer',
      'Email kind and founder voice when available',
      'What the owner told GROS this email must say, whatever it is about (news, an event, a survey, a sale, an apology): its days, dates, prices and numbers are checked, his own web address becomes a link, and no plain letter replaces it',
      'The writing style the owner chose (Plain, Warm, Funny …) or his own words for it; it wins over the founder voice',
      'How the owner wants text emails: a note, an update or a story, and with a P.S. or not',
      'When the owner reads the email in “Send an email” and asks for a change: the letter he read and his words'
    ],
    'Subject, preheader, greeting, paragraphs, sign-off and P.S.',
    'Per-brand examples, banned words, kind-specific constraints, founder voice and reading level are appended after the editable base. Signature and offer placement remain code-controlled. In “Send an email” the letter is written and shown before anything is created; the build then uses exactly the letter he read.',
    'features/letter/writer.ts',
    'features/campaign-workspace/letter-preview.ts'
  ),
  'content-locker': guide(
    'After copy is written, before visual design.',
    ['Written email', 'Locked brief and selected products'],
    'Validated message content for design.',
    'Design consumes the locked message; generated instructions cannot alter product or offer eligibility checks.',
    'features/email-build/content.ts'
  ),
  'art-director': guide(
    'Before the designed sections are drawn.',
    ['Locked content', 'Brand design tokens and available pictures'],
    'A visual storyboard for the email.',
    'Only eligible assets and confirmed content are available.',
    'features/studio/storyboard.ts'
  ),
  'section-designer': guide(
    'For each section on the design-studio path.',
    [
      'Section content and storyboard',
      'Brand fonts, colors, assets and a reference when present'
    ],
    'The section’s HTML/CSS design.',
    'Rendering constraints, asset checks and retry feedback stay in the call context.',
    'features/studio/designer.ts'
  ),
  'design-critic': guide(
    'After an individual section is rendered.',
    ['Rendered section pictures', 'Section requirements and brand context'],
    'Section design scores and fixes.',
    'This edits only the section critic. Whole-email critique has its own prompt.',
    'features/studio/critic.ts'
  ),
  'design-critic-email': {
    ...guide(
      'After the complete email is rendered.',
      [
        '600px desktop picture',
        '375px phone picture',
        'Dark-mode view when available'
      ],
      'Whole-email scores and up to six fixes.',
      'Its prompt is independent from the section critic. Both still share learned design rules and historical run totals.',
      'features/studio/email-critic.ts'
    ),
    tracking: 'shared'
  },
  'visual-inspector': guide(
    'During the build’s visual inspection step.',
    ['Rendered email and picture facts'],
    'Visual faults that must be fixed.',
    'Image/layout checks in code still run alongside the model.',
    'features/email-build/design.ts'
  ),
  'brand-inspector': guide(
    'Before the email passes final quality checks.',
    ['Email content and design', 'Brand book and confirmed facts'],
    'Brand consistency findings.',
    'The validator checks the structured verdict before it is used.',
    'features/email-build/inspect.ts'
  ),
  'email-inspector': guide(
    'At the final inspection before draft export.',
    ['Completed email', 'Content, brand and email constraints'],
    'An inspection verdict with required fixes.',
    'A prompt edit does not grant sending permission or bypass validation.',
    'features/email-build/inspect.ts'
  ),
  'email-classifier': guide(
    'When collected competitor emails are processed.',
    ['Email content, subject and available screenshot'],
    'Industry, email type, offer, season, angle and brand-size labels.',
    'Classification output is limited to supported labels.',
    'features/intelligence/classifier.ts'
  ),
  'section-tagger': guide(
    'When a collected email is split into sections.',
    ['Section HTML and available image crop'],
    'Family, layout, purpose and style labels.',
    'Low-confidence answers can retry on a stronger model tier.',
    'features/intelligence/tagger.ts'
  ),
  'variant-maker': guide(
    'When a section can become a reusable library block.',
    [
      'Section structure, with its picture when there is one',
      'Supported block family and layout constraints'
    ],
    'A reusable structural block variant.',
    'Competitor words and assets are excluded. The instructions state the size limits because Google refuses an answer format that carries them; code checks every answer against the same limits. Deduplication and quality checks remain in code.',
    'features/intelligence/maker.ts',
    'features/intelligence/variants.ts',
    'features/inbox/variants.ts'
  ),
  'gros-assistant': guide(
    'For each step of an Ask GROS conversation.',
    [
      'Question and conversation history',
      'A fresh workspace snapshot: brand profile, approved offers and discount limit, approved angles with the order to use them in, recent GROS campaigns and the Klaviyo connection',
      'Saved store reads on request: the campaign calendar, sent email results, flow results, customer groups, what GROS needs, and the store’s own learned rules',
      'One flow on request: what starts it, who is left out, and each message with its time, subject, sent, clicked and sales of 7, 30 or 90 days, the same numbers as on its page; also what its emails say, read from Klaviyo',
      'Earlier chats on request: the chats the person who asks may see, and the older part of a long chat. In a chat shared with the team, only shared chats; never saved with the reply’s evidence',
      'The app’s pages with what each is for, so it can send the owner to the right one',
      'The days he is closed, in the workspace snapshot of every question',
      'While Autopilot is on: the draft it asks about, the campaigns that go out next and what he told it, each with its id',
      'His popups on request: on or off, visitors and sign-ups with their period, GROS’s tests and open warnings; never a visitor or an email address',
      'Authorized tool observations, including live stock and discount codes from the brand’s Shopify store when it is connected',
      'Available attachments, active campaign choices and local time. In “Send an email” and “Launch a sequence”: the question on screen, his answers and the store’s products, codes and audiences',
      'The owner’s hard rules (Brand, Do’s and don’ts) and the rules he turned down'
    ],
    'A reply with up to two page buttons, structured proposal or authorized tool requests. While Autopilot is on, also one order he gave in his own words, such as skip this email, move it or stop sending: the app does it with his own login, and an order that lets an email go out runs only on a plain yes that code checks, otherwise he presses one button (features/autopilot/pilot.ts). It answers in one or two short sentences unless he asks for an analysis, a plan or an email, and explains Autopilot as five short steps. When the owner names a discount code of his store and its percent, an offer to save it: code checks that he typed both himself in this chat, the percent as a percent and next to the code, and only the owner’s click saves it; nothing is offered while “Send an email” or “Launch a sequence” is open (features/gros/code-offer.ts). When he asks for a new code and his Shopify store is connected with its own key, an offer to make it: GROS may propose the name, the percent must be one he typed, and only the owner’s click makes it, never above the most he allows (features/shopify/make-code.ts). When he names a day of his brand, such as its anniversary or a launch, an offer to add it to Holidays under the same rules: code checks that he typed the day next to a word of its name, and only the owner’s click adds it (features/gros/date-offer.ts). When he says he is closed or wants no emails on certain days, an offer to keep those days free under the same rules: new plans and ideas then leave them empty, while scheduled emails and flows still go out. Two stretches are never joined into one; when code can’t find the days in his words, the owner reads how to write them instead. A month plan with an email on a closed day names that email under the reply (features/gros/closed-offer.ts). Very rarely also a hard rule for every email, offered only when the owner’s own words say it is lasting; code checks the quote, and nothing is saved before he says yes (features/brand-rules/rules.ts, added after these instructions).',
    'Answer the current question in the owner’s language, use verified context, and preserve choices during edits. Everyday questions (what goes out, how emails did, who the customers are, what is broken) are answered from saved reads before a paid analytics question. Page addresses are checked by the app: only its own pages and items a tool returned. In “Send an email” it takes any email the owner describes, never one from a list: it decides text or designed for that email, makes its own short list of questions for it (a detail only this email needs, or products, a discount, who gets it, the day), gives words to find fitting designs, and passes on a change to the written email. When he wants a new discount code there and his store lets GROS make one, it fills the card “Make a new code” with a name and only what he said; his press makes it. In “Launch a sequence” it also passes on which messages of the plan the owner wants out or back in; the app checks the titles, does it and says so. Every step runs on Claude Sonnet, which thinks before it answers, when the Anthropic key is set. An answer that cannot be used is asked again once, and the copy model is the backup (features/ai/chat.ts, the same for every GROS chat); GROS_DEEP_CHAT=off keeps every chat on the copy model. It looks things up in the store before it asks, and when the owner says “you decide” it chooses and says why. The worker supplies evidence and the runtime adds relevant memory. Tool allowlists, tenant access and confirmations are enforced separately.',
    'features/gros/agent.ts',
    'features/gros/worker.ts',
    'features/ai/chat.ts',
    'features/ai/chat-rules.ts',
    'features/gros/app-pages.ts',
    'features/gros/store-reads.ts',
    'features/gros/earlier-chats.ts',
    'features/gros/one-flow.ts',
    'features/gros/popup-results.ts',
    'features/gros/date-offer.ts',
    'features/gros/code-offer.ts',
    'features/shopify/make-code.ts',
    'features/gros/closed-offer.ts',
    'features/autopilot/pilot.ts',
    'features/autopilot/view.ts'
  ),
  'section-labeller': {
    ...guide(
      'On the legacy single-family section-labeling path.',
      [
        'Visible section text',
        'Counts of pictures, prices, links, rows and columns'
      ],
      'One supported block type or unsure, plus confidence.',
      'The fixed catalog remains in the output schema; unavailable AI uses labeled sample rules.',
      'features/blocks/labeller.ts'
    ),
    tracking: 'job'
  },
  'competitor-breakdown': {
    ...guide(
      'Automatically after a followed brand receives emails, then every ten days.',
      [
        'Observed sending cadence and offers',
        'Subjects, themes, layouts and repeated patterns'
      ],
      'Headline, cadence, offers, angles, design, repeats and one takeaway.',
      'No competitor revenue/open-rate data is available. The checked answer falls back to a report from numbers when unusable.',
      'features/inspiration/breakdown.ts',
      'features/inspiration/breakdown-run.ts'
    ),
    tracking: 'job'
  },
  'email-rewriter': {
    ...guide(
      'When an owner rewrites an uploaded or pasted email.',
      [
        'Own-brand facts, voice and rules',
        'Allowed destination links',
        'Owner note and source email segments'
      ],
      'New subject options, preheader, body, CTA and matching text segments.',
      'The source is untrusted data. HTML structure is retained by code, segment IDs and destinations are validated, and the job records the prompt version.',
      'features/email-generation/prompt.ts',
      'features/email-generation/rewrite.ts',
      'features/email-generation/worker.ts'
    ),
    tracking: 'job'
  }
}
