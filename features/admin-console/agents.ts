import { autopilotPlannerAgent } from '@/features/autopilot/plan'
import {
  clientDesignInstructions,
  clientDesignPlaybookKey,
  clientDesignPlaybookVersion
} from '@/features/client-design/playbook'
import {
  flowStepInstructions,
  flowStepPromptKey,
  flowStepPromptVersion
} from '@/features/journey/step'
import {
  flowTextInstructions,
  flowTextPromptKey,
  flowTextPromptVersion
} from '@/features/journey/text-step'
import {
  liveFlowEditInstructions,
  liveFlowEditOutput,
  liveFlowEditPromptKey,
  liveFlowEditPromptVersion
} from '@/features/journey/live-edit/talk'
import {
  flowTalkInstructions,
  flowTalkOutput,
  flowTalkPromptKey,
  flowTalkPromptVersion
} from '@/features/journey/talk'
import {
  segmentDescribeInstructions,
  segmentDescribeOutput,
  segmentDescribePromptKey,
  segmentDescribePromptVersion
} from '@/features/segments/describe'
import {
  monthOfferInstructions,
  monthOfferOutput,
  monthOfferPromptKey,
  monthOfferPromptVersion
} from '@/features/campaign-workspace/month-offer'
import 'server-only'
import {
  v9MapAgent,
  v9SectionAgent,
  v9ProofAgent,
  v9PhotosAgent,
  v9ArtAgent,
  v9ImageCheckAgent,
  v9BuildAgent,
  v9ReviewAgent
} from '@/features/email-replica/v9/prompts'
import {
  learnFromAdsInstructions,
  learnFromAdsKey,
  learnFromAdsVersion
} from '@/features/angles/ads-prompt'
import {
  emailAngleMatcher,
  emailAngleReader
} from '@/features/angles/email-reader'
import { winnerReader, winningIdeaMaker } from '@/features/winning-ideas/agents'
import { emailPictureReader } from '@/features/angles/email-picture-reader'
import { cloneObjectSegmenter } from '@/features/figma-design/clone-object-segmenter'
import { measuredFigmaDesigner } from '@/features/figma-design/clone-designer-agent'
import {
  measuredReferenceAnalyst,
  measuredReferenceBatchAnalyst
} from '@/features/figma-design/clone-reference-analysis'
import {
  measuredSlotMapper,
  measuredCopyFitter
} from '@/features/figma-design/clone-plan-agents'
import {
  baselineSectionReviewer,
  baselineWholeReviewer
} from '@/features/figma-design/clone-baseline-review'
import {
  cloneReferenceAnalyst,
  cloneSlotMapper,
  cloneCopyFitter,
  cloneScenePlanner,
  cloneArtCritic,
  cloneSectionBuilder
} from '@/features/figma-design/clone-generation-agents'
import {
  cloneVisualReviewer,
  cloneWholeReviewer,
  cloneRepairPlanner
} from '@/features/figma-design/clone-review-agents'
import { exactCloneAgent } from '@/features/figma-design/exact-clone'
import { testIdeasAgent } from '@/features/ab-tests/ideas-agent'
import { popupOptimizationAgent } from '@/features/popups/optimization-agent'
import { popupChallengerAgent } from '@/features/popups/challenger'
import { popupDisplayAgent } from '@/features/popups/display-agent'
import { popupEditorAgent } from '@/features/popups/edit-agent'
import { photoCheckAgent } from '@/features/popups/photo-check'
import { popupFromAgent } from '@/features/popups/from-agent'
import { popupPhotoRankAgent } from '@/features/popups/photo-rank'
import type { AiPurpose } from '@/lib/providers/gemini-pricing'
import type { AgentDefinition } from '@/features/agents/runtime'
import { contentLockerAgent } from '@/features/email-build/content'
import { visualInspectorAgent } from '@/features/email-build/design'
import {
  brandInspectorAgent,
  emailInspectorAgent
} from '@/features/email-build/inspect'
import { sectionPlannerAgent } from '@/features/email-build/sections'
import { copywriterVersion } from '@/features/email-build/copywriter'
import { copywriterInstructions } from '@/features/assembly/assemble'
import {
  fixedCopywriterInstructions,
  fixedCopywriterVersion
} from '@/features/assembly/modes'
import {
  labelInstructions,
  labelPromptVersion
} from '@/features/blocks/labeller'
import {
  breakdownInstructions,
  breakdownPromptVersion
} from '@/features/inspiration/breakdown'
import {
  rewriteInstructions,
  rewritePromptVersion
} from '@/features/email-generation/prompt'
import {
  replicaAgent,
  replicaRepairAgent
} from '@/features/email-replica/agent'
import {
  draftRevisionInstructions,
  draftRevisionOutput,
  draftRevisionPromptVersion,
  pictureSwapInstructions,
  pictureSwapOutput,
  pictureSwapPromptVersion,
  referenceCopyInstructions,
  referenceCopyOutput,
  referenceCopyPromptVersion
} from '@/features/email-replica/copy-prompt'
import { promptGuides, type PromptGuide } from './prompt-guides'
import { designInspectorAgent } from '@/features/email-replica/inspector'
import {
  designPlanAgent,
  sectionBuilderAgent
} from '@/features/email-replica/designer/agents'
import { grosAgent } from '@/features/gros/agent'
import { emailCatalogClassifier } from '@/features/admin-email-catalog/agent'
import { emailClassifier } from '@/features/intelligence/classifier'
import { variantMaker } from '@/features/intelligence/maker'
import { sectionTagger } from '@/features/intelligence/tagger'
import {
  letterWriterVersion,
  letterInstructions
} from '@/features/letter/writer'
import { adsAnalyst } from '@/features/onboarding/ads/analyst'
import { catalogAnalyst } from '@/features/onboarding/catalog/analyst'
import { historian } from '@/features/onboarding/history/historian'
import { reviewsReader } from '@/features/onboarding/reviews/reader'
import { siteReader } from '@/features/onboarding/site/reader'
import { strategistAgent } from '@/features/onboarding/strategist'
import { competitorMapperAgent } from '@/features/strategy/competitors'
import {
  briefWriterAgent,
  calendarPlannerAgent,
  strategyCriticAgent
} from '@/features/strategy/plan'
import { brandPulseAgent } from '@/features/strategy/pulse'
import { designCriticAgent } from '@/features/studio/critic'
import { sectionDesignerAgent } from '@/features/studio/designer'
import { emailCriticAgent } from '@/features/studio/email-critic'
import { artDirectorAgent } from '@/features/studio/storyboard'

/**
 * ADM-PROMPTS: every GROS agent the admin can see, in the order the work
 * happens. `key` identifies the editable template, including direct workers
 * and variants that share learned rules/run names with a parent agent.
 */
export type AgentStage =
  | 'Learning the brand'
  | 'Planning'
  | 'Building an email'
  | 'Block library'
  | 'Ask GROS chat'
  | 'Competitor analysis'
  | 'Popups'
  | 'A/B tests'

export type AgentEntry = {
  key: string
  label: string
  does: string
  stage: AgentStage
  codeVersion: string
  purpose: AiPurpose
  /** The instructions in code; null when they are built for each email. */
  instructions: string | null
  /** Why it cannot be edited here; null when it can. */
  locked: string | null
  /**
   * The caller picks the model tier for each call (the onboarding readers
   * and the block library), so an edit cannot change it.
   */
  tierFixed: boolean
  guide?: PromptGuide
  schema?: { name: string; definition: Record<string, unknown> }
  maxOutputTokens?: number
  temperature?: number
  usesBrandBook?: boolean
}

type AnyDef = AgentDefinition<never, unknown>

/** Agents run through `agentAsk`, which passes its own tier each call. */
const tierSetPerCall = new Set([
  'site-reader',
  'catalog-analyst',
  'reviews-reader',
  'ads-analyst',
  'klaviyo-historian',
  'email-picture-reader',
  'email-angle-reader',
  'email-angle-matcher',
  'winning-email-reader',
  'winning-idea-maker',
  'variant-maker',
  'email-classifier',
  'section-tagger'
])

const from = (
  def: AnyDef,
  label: string,
  does: string,
  stage: AgentStage,
  locked: string | null = null
): AgentEntry => ({
  key: def.promptKey ?? def.name,
  label,
  does,
  stage,
  codeVersion: def.version,
  purpose: def.purpose,
  instructions: def.instructions,
  schema: def.schema,
  maxOutputTokens: def.maxOutputTokens,
  temperature: def.temperature,
  usesBrandBook: def.usesBrandBook,
  locked,
  tierFixed: tierSetPerCall.has(def.name)
})

const d = (def: unknown) => def as AnyDef

const entries: AgentEntry[] = [
  from(
    d(emailCatalogClassifier),
    'Admin email classifier',
    'Profiles uploaded email files and Figma designs so GROS can recommend them as references.',
    'Competitor analysis'
  ),
  {
    key: clientDesignPlaybookKey,
    label: 'Client Claude email design',
    does: 'Gives the connected Claude account the reference design playbook.',
    stage: 'Building an email',
    codeVersion: clientDesignPlaybookVersion,
    purpose: 'copy',
    instructions: clientDesignInstructions,
    locked: null,
    tierFixed: true
  },
  {
    key: flowStepPromptKey,
    label: 'Client Claude flow email',
    does: 'Tells Claude how to write one email of a flow and design it in the owner’s design pack.',
    stage: 'Building an email',
    codeVersion: flowStepPromptVersion,
    purpose: 'copy',
    instructions: flowStepInstructions,
    locked: null,
    tierFixed: true
  },
  {
    key: flowTextPromptKey,
    label: 'Client Claude flow text',
    does: 'Tells Claude how to write one text message of an automated flow.',
    stage: 'Building an email',
    codeVersion: flowTextPromptVersion,
    purpose: 'copy',
    instructions: flowTextInstructions,
    locked: null,
    tierFixed: true
  },
  {
    key: liveFlowEditPromptKey,
    label: 'Edit a live flow by chat',
    does: 'Answers questions about a flow in Klaviyo, and turns the owner’s wishes into changes to check and push.',
    stage: 'Building an email',
    codeVersion: liveFlowEditPromptVersion,
    purpose: 'copy',
    instructions: liveFlowEditInstructions,
    schema: liveFlowEditOutput,
    locked: null,
    tierFixed: true
  },
  {
    key: flowTalkPromptKey,
    label: 'Talk to GROS about a flow',
    does: 'Answers questions beside a flow, and tells a question from a change for Claude.',
    stage: 'Building an email',
    codeVersion: flowTalkPromptVersion,
    purpose: 'copy',
    instructions: flowTalkInstructions,
    schema: flowTalkOutput,
    locked: null,
    tierFixed: true
  },
  {
    key: monthOfferPromptKey,
    label: 'Read an offer for the month',
    does: 'Reads the offer the owner explains in his own words on Plan my month.',
    stage: 'Planning',
    codeVersion: monthOfferPromptVersion,
    purpose: 'copy',
    instructions: monthOfferInstructions,
    schema: monthOfferOutput,
    locked: null,
    tierFixed: true
  },
  from(
    d(winnerReader),
    'Winning email reader',
    'Takes the best past emails apart into what can be used again: angle, layout, story and button.',
    'Planning'
  ),
  from(
    d(winningIdeaMaker),
    'Winning idea maker',
    'Turns each past winner into one new idea for the month that is planned.',
    'Planning'
  ),
  {
    key: segmentDescribePromptKey,
    label: 'Describe a segment',
    does: 'Turns the owner’s own words about who an email is for into segment rules.',
    stage: 'Planning',
    codeVersion: segmentDescribePromptVersion,
    purpose: 'copy',
    instructions: segmentDescribeInstructions,
    schema: segmentDescribeOutput,
    locked: null,
    tierFixed: true
  },
  from(
    d(v9MapAgent),
    'Reference master map',
    'Maps the reference across the full canvas.',
    'Building an email'
  ),
  from(
    d(v9SectionAgent),
    'Reference section dissection',
    'Dissects one section from its measured evidence.',
    'Building an email'
  ),
  from(
    d(v9ProofAgent),
    'Reference section map proof',
    'Corrects one section against its redraw.',
    'Building an email'
  ),
  from(
    d(v9PhotosAgent),
    'Reference photo matcher',
    'Selects an owned asset or generation request for every slot.',
    'Building an email'
  ),
  from(
    d(v9ArtAgent),
    'Reference asset art director',
    'Prepares composition and label-preserving generation requests.',
    'Building an email'
  ),
  from(
    d(v9ImageCheckAgent),
    'Reference image checker',
    'Evaluates one generated image at its cropped email size.',
    'Building an email'
  ),
  from(
    d(v9BuildAgent),
    'Reference HTML builder',
    'Writes complete HTML and visual effects for the proven layout.',
    'Building an email'
  ),
  from(
    d(v9ReviewAgent),
    'Reference email reviewer',
    'Reviews a rendered draft against the original and returns repairs.',
    'Building an email'
  ),

  from(
    d(popupChallengerAgent),
    'Popup test writer',
    'Writes one headline or button alternative for a live popup test; code allows only those words, never the offer, list or consent.',
    'Popups'
  ),
  from(
    d(testIdeasAgent),
    'A/B test finder',
    'Orders the tests a store’s flows can run now, says why, and writes the other subject. Code decides which tests exist, their codes and percents.',
    'A/B tests'
  ),
  from(
    d(popupOptimizationAgent),
    'Popup optimization preview',
    'Proposes a real-photo, headline, button or timing alternative for preview comparison; never runs a live experiment.',
    'Ask GROS chat'
  ),
  from(
    d(popupDisplayAgent),
    'Popup display optimizer',
    'Chooses fixed timing and frequency from brand context; preserves targeting and returns a draft only.',
    'Ask GROS chat'
  ),
  from(
    d(popupEditorAgent),
    'Popup editor',
    'Edits the selected popup step using brand memory; returns an undoable draft, never publishes.',
    'Ask GROS chat'
  ),
  from(
    d(popupFromAgent),
    'Popup from a picture',
    'Looks at a popup the owner likes (his screenshot, or the pictures a link shows), names the nearest style and its arrangement, and writes new words for the brand. Code builds the popup and adds the offer.',
    'Popups'
  ),
  from(
    d(popupPhotoRankAgent),
    'Popup photo chooser',
    'Orders a popup’s clean candidate photos (small copies) for its picture: the slot’s shape, a clear subject, the product and the brand’s colours. Code accepts only an order of the photos it sent.',
    'Popups'
  ),
  from(
    d(photoCheckAgent),
    'Photo check',
    'Checks each brand photo once for words, badges, arrows and watermarks, and where its subject is, so popups only use clean photos.',
    'Learning the brand'
  ),
  from(
    d(siteReader),
    'Site reader',
    'Reads the store’s website pages.',
    'Learning the brand'
  ),
  from(
    d(catalogAnalyst),
    'Catalog analyst',
    'Finds the hero products and price bands.',
    'Learning the brand'
  ),
  from(
    d(reviewsReader),
    'Reviews reader',
    'Pulls the customers’ own words from reviews.',
    'Learning the brand'
  ),
  from(
    d(adsAnalyst),
    'Ads analyst',
    'Reads the store’s ads for angles and offers.',
    'Learning the brand'
  ),
  from(
    d(emailPictureReader),
    'Past email picture reader',
    'Copies the words on the pictures of each sent email, once, so its angle can be found.',
    'Learning the brand'
  ),
  from(
    d(emailAngleReader),
    'Past email angle reader',
    'Gives each sent email its reason to buy, and keeps its offer and holiday apart.',
    'Learning the brand'
  ),
  from(
    d(emailAngleMatcher),
    'Past email angle matcher',
    'Sees which newly found angles the brand already has in other words, so no reason is suggested twice.',
    'Learning the brand'
  ),
  {
    key: learnFromAdsKey,
    label: 'Learn from my ads',
    does: 'The prompt the owner opens in Claude to read the angles of the brand’s Meta ads.',
    stage: 'Learning the brand',
    codeVersion: learnFromAdsVersion,
    purpose: 'review',
    instructions: learnFromAdsInstructions,
    locked: null,
    tierFixed: true
  },
  from(
    d(historian),
    'Klaviyo historian',
    'Learns what past emails won and lost.',
    'Learning the brand'
  ),
  from(
    d(strategistAgent),
    'Brand strategist',
    'Writes the strategy from the Brand book.',
    'Learning the brand'
  ),
  from(
    d(brandPulseAgent),
    'Brand pulse',
    'Says what changed for the brand lately.',
    'Planning'
  ),
  from(
    d(competitorMapperAgent),
    'Competitor mapper',
    'Maps what competitors send and when.',
    'Planning'
  ),
  from(
    d(calendarPlannerAgent),
    'Calendar planner',
    'Plans the next 15 days of emails.',
    'Planning'
  ),
  from(
    d(autopilotPlannerAgent),
    'Autopilot planner',
    'Plans the campaigns GROS sends by itself for a store on Autopilot.',
    'Planning'
  ),
  from(
    d(briefWriterAgent),
    'Brief writer',
    'Writes the brief for each planned email.',
    'Planning'
  ),
  from(
    d(strategyCriticAgent),
    'Strategy critic',
    'Checks the plan before it is used.',
    'Planning'
  ),
  from(
    d(sectionPlannerAgent),
    'Section planner',
    'Picks the email’s blocks, top to bottom.',
    'Building an email'
  ),
  from(
    d(exactCloneAgent),
    'Figma exact reference clone',
    'Reproduces the complete original composition within measured geometry; blocks instead of substituting a remix.',
    'Building an email'
  ),
  from(
    d(measuredSlotMapper),
    'Measured clone slot mapper',
    'Maps owned products, colours, fonts and generated-art requests into measured reference slots.',
    'Building an email'
  ),
  from(
    d(measuredFigmaDesigner),
    'Measured Figma section designer',
    'Builds a source-grounded native section through the validated Figma tool adapter.',
    'Building an email'
  ),
  from(
    d(measuredCopyFitter),
    'Measured clone copy fitter',
    'Writes brand copy for fixed measured slots and revises it from native font measurements.',
    'Building an email'
  ),
  from(
    d(cloneReferenceAnalyst),
    'Figma reference analyst',
    'Labels code-measured reference elements and records every distinctive detail.',
    'Building an email'
  ),
  from(
    d(cloneObjectSegmenter),
    'Source product segmentation',
    'Separates physical source products into masks for independent pixel measurement.',
    'Building an email'
  ),
  from(
    d(measuredReferenceBatchAnalyst),
    'Measured reference batch analyst',
    'Labels bounded disjoint source measurements and preserves full-section coverage.',
    'Building an email'
  ),
  from(
    d(measuredReferenceAnalyst),
    'Measured reference analyst',
    'Labels actual OCR/colour/contour evidence without inventing coordinates.',
    'Building an email'
  ),
  from(
    d(cloneSlotMapper),
    'Figma brand slot mapper',
    'Maps owned assets, verified facts, fonts and colour roles into fixed reference slots.',
    'Building an email'
  ),
  from(
    d(cloneCopyFitter),
    'Figma measured copy fitter',
    'Rewrites words until code verifies their fit in the actual brand font.',
    'Building an email'
  ),
  from(
    d(cloneScenePlanner),
    'Figma scene planner',
    'Plans reference-shaped backdrops with locked real-product placements.',
    'Building an email'
  ),
  from(
    d(cloneArtCritic),
    'Figma artwork critic',
    'Rejects broken scenes, weak composition and altered product pixels.',
    'Building an email'
  ),
  from(
    d(cloneSectionBuilder),
    'Figma measured section builder',
    'Assembles one measured section from mapped assets and fitted copy.',
    'Building an email'
  ),
  from(
    d(cloneVisualReviewer),
    'Figma section visual reviewer',
    'Checks actual native renders against measured reference sections.',
    'Building an email'
  ),
  from(
    d(baselineSectionReviewer),
    'Clone baseline section reviewer',
    'Reviews actual fixture section images through Gemini for the phase report.',
    'Building an email'
  ),
  from(
    d(baselineWholeReviewer),
    'Clone baseline whole-email reviewer',
    'Checks the full baseline after every section passes.',
    'Building an email'
  ),
  from(
    d(cloneWholeReviewer),
    'Figma whole-email reviewer',
    'Checks scrolling rhythm and complete design resemblance after section checks.',
    'Building an email'
  ),
  from(
    d(cloneRepairPlanner),
    'Figma targeted repair planner',
    'Routes defects to their cause and rebuilds only failed sections within three rounds.',
    'Building an email'
  ),
  from(
    d(replicaAgent),
    'Reference email replicator',
    'Rebuilds a reference design using the brand’s own identity and assets.',
    'Building an email'
  ),
  from(
    d(designPlanAgent),
    'Reference design planner',
    'Plans a reference rebuild section by section: purpose, block or custom, swaps, photos and one shared look.',
    'Building an email'
  ),
  from(
    d(sectionBuilderAgent),
    'Reference section builder',
    'Builds one planned section: fills a tested block, or writes the section to match the reference.',
    'Building an email'
  ),
  from(
    d(replicaRepairAgent),
    'Reference email correction',
    'Corrects the saved replica while preserving its layout.',
    'Building an email'
  ),
  {
    key: 'reference-copy-rewrite',
    label: 'Reference email copy rewrite',
    does: 'Suggests revised copy for one line in a reference email draft.',
    stage: 'Building an email',
    codeVersion: referenceCopyPromptVersion,
    purpose: 'copy',
    instructions: referenceCopyInstructions,
    schema: referenceCopyOutput,
    locked: null,
    tierFixed: true
  },
  {
    key: 'reference-draft-revision',
    label: 'Campaign design conversation',
    does: 'Suggests in-place subject, preview and email copy edits from the GROS conversation, and passes picture requests on.',
    stage: 'Building an email',
    codeVersion: draftRevisionPromptVersion,
    purpose: 'copy',
    instructions: draftRevisionInstructions,
    schema: draftRevisionOutput,
    locked: null,
    tierFixed: true
  },
  {
    key: 'reference-picture-swap',
    label: 'Campaign picture swap',
    does: 'Looks at the email’s pictures, the store’s photos and the reference email, and proposes another photo.',
    stage: 'Building an email',
    codeVersion: pictureSwapPromptVersion,
    purpose: 'copy',
    instructions: pictureSwapInstructions,
    schema: pictureSwapOutput,
    locked: null,
    tierFixed: true
  },
  from(
    d(designInspectorAgent),
    'Design inspector',
    'Looks at the finished phone version for cut-off words, cropped photos and wrong photos.',
    'Building an email'
  ),
  {
    key: 'copywriter',
    label: 'Copywriter',
    does: 'Writes the words of each block.',
    stage: 'Building an email',
    codeVersion: copywriterVersion,
    purpose: 'copy',
    instructions: copywriterInstructions,
    locked: null,
    tierFixed: true
  },
  {
    key: 'copywriter-fixed',
    label: 'Reference-layout copywriter',
    does: 'Writes copy for an exact or rebranded reference layout.',
    stage: 'Building an email',
    codeVersion: fixedCopywriterVersion,
    purpose: 'copy',
    instructions: fixedCopywriterInstructions,
    locked: null,
    tierFixed: true
  },
  {
    key: 'letter-writer',
    label: 'Letter writer',
    does: 'Writes plain-text letter emails.',
    stage: 'Building an email',
    codeVersion: letterWriterVersion,
    purpose: 'copy',
    instructions: letterInstructions.join('\n'),
    locked: null,
    tierFixed: false
  },
  from(
    d(contentLockerAgent),
    'Content locker',
    'Fixes the message before design starts.',
    'Building an email'
  ),
  from(
    d(artDirectorAgent),
    'Art director',
    'Plans the pictures for the email.',
    'Building an email'
  ),
  from(
    d(sectionDesignerAgent),
    'Section designer',
    'Designs each block.',
    'Building an email'
  ),
  from(
    d(designCriticAgent),
    'Design critic',
    'Judges each designed block.',
    'Building an email'
  ),
  {
    ...from(
      d(emailCriticAgent),
      'Design critic (whole email)',
      'Judges the finished email on desktop and phone.',
      'Building an email'
    ),
    key: 'design-critic-email'
  },
  from(
    d(visualInspectorAgent),
    'Visual inspector',
    'Checks pictures and layout for faults.',
    'Building an email'
  ),
  from(
    d(brandInspectorAgent),
    'Brand inspector',
    'Checks the email against the brand.',
    'Building an email'
  ),
  from(
    d(emailInspectorAgent),
    'Email inspector',
    'Final check before the draft goes to Klaviyo.',
    'Building an email'
  ),
  from(
    d(emailClassifier),
    'Email classifier',
    'Labels inspiration emails.',
    'Block library'
  ),
  from(
    d(sectionTagger),
    'Section tagger',
    'Tags each block of an inspiration email.',
    'Block library'
  ),
  from(
    d(variantMaker),
    'Variant maker',
    'Makes new block variants for the library.',
    'Block library'
  ),
  from(
    d(grosAgent),
    'GROS assistant',
    'Answers the owner in the Ask GROS chat.',
    'Ask GROS chat'
  ),
  {
    key: 'section-labeller',
    label: 'Section labeller',
    does: 'Labels one section on the legacy inbox path.',
    stage: 'Block library',
    codeVersion: labelPromptVersion,
    purpose: 'label',
    instructions: labelInstructions,
    locked: null,
    tierFixed: true
  },
  {
    key: 'competitor-breakdown',
    label: 'Competitor report',
    does: 'Explains a competitor’s sending strategy from collected emails.',
    stage: 'Competitor analysis',
    codeVersion: breakdownPromptVersion,
    purpose: 'review',
    instructions: breakdownInstructions,
    locked: null,
    tierFixed: true
  },
  {
    key: 'email-rewriter',
    label: 'Email rewriter',
    does: 'Rewrites a pasted email for the owner’s brand.',
    stage: 'Building an email',
    codeVersion: rewritePromptVersion,
    purpose: 'copy',
    instructions: rewriteInstructions,
    locked: null,
    tierFixed: true
  }
]

export const agentEntries: AgentEntry[] = entries.map((entry) => ({
  ...entry,
  guide: promptGuides[entry.key]
}))

export const agentStages: AgentStage[] = [
  'Learning the brand',
  'Planning',
  'Building an email',
  'Block library',
  'Competitor analysis',
  'Ask GROS chat',
  'Popups',
  'A/B tests'
]

export function agentEntry(key: string): AgentEntry | null {
  return agentEntries.find((a) => a.key === key) ?? null
}

/** An agent an admin edit may be saved for. */
export function editableAgent(key: string): AgentEntry | null {
  const a = agentEntry(key)
  return a && !a.locked && a.instructions ? a : null
}
