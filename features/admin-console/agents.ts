import 'server-only'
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
import { grosAgent } from '@/features/gros/agent'
import { emailClassifier } from '@/features/intelligence/classifier'
import { variantMaker } from '@/features/intelligence/maker'
import { sectionTagger } from '@/features/intelligence/tagger'
import { letterWriterVersion } from '@/features/letter/writer'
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
 * happens. `key` is the agent's run name, which is what an admin edit is
 * saved under. Agents whose instructions are built for each email, or that
 * share a run name with another agent, are shown but cannot be edited.
 */
export type AgentStage =
  | 'Learning the brand'
  | 'Planning'
  | 'Building an email'
  | 'Block library'
  | 'Ask GROS chat'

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
}

type AnyDef = AgentDefinition<never, unknown>

/** Agents run through `agentAsk`, which passes its own tier each call. */
const tierSetPerCall = new Set([
  'site-reader',
  'catalog-analyst',
  'reviews-reader',
  'ads-analyst',
  'klaviyo-historian',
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
  key: def.name,
  label,
  does,
  stage,
  codeVersion: def.version,
  purpose: def.purpose,
  instructions: def.instructions,
  locked,
  tierFixed: tierSetPerCall.has(def.name)
})

const d = (def: unknown) => def as AnyDef

export const agentEntries: AgentEntry[] = [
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
  {
    key: 'copywriter',
    label: 'Copywriter',
    does: 'Writes the words of each block.',
    stage: 'Building an email',
    codeVersion: copywriterVersion,
    purpose: 'copy',
    instructions: null,
    locked: 'Its instructions are built for each email from the brief.',
    tierFixed: false
  },
  {
    key: 'letter-writer',
    label: 'Letter writer',
    does: 'Writes plain-text letter emails.',
    stage: 'Building an email',
    codeVersion: letterWriterVersion,
    purpose: 'copy',
    instructions: null,
    locked: 'Its instructions are built for each email from the brief.',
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
      'Building an email',
      'It shares its run name with the Design critic. Edit that one.'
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
  )
]

export const agentStages: AgentStage[] = [
  'Learning the brand',
  'Planning',
  'Building an email',
  'Block library',
  'Ask GROS chat'
]

export function agentEntry(key: string): AgentEntry | null {
  return agentEntries.find((a) => a.key === key) ?? null
}

/** An agent an admin edit may be saved for. */
export function editableAgent(key: string): AgentEntry | null {
  const a = agentEntry(key)
  return a && !a.locked && a.instructions ? a : null
}
