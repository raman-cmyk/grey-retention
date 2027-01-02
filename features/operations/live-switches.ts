import 'server-only'
import { aiSetup } from '@/features/ai/setup'
import { emailAgentsOn } from '@/features/email-build/agents'
import { draftPushLive } from '@/features/klaviyo-push/live'
import { klaviyoMode } from '@/features/connections/live-klaviyo'
import { shopifyMode, signInConfig } from '@/features/shopify/mode'
import { designStudioOn } from '@/features/studio/waits'
import { libraryCopyOn } from '@/features/email-build/library-copy'
import { uploadCopyOn } from '@/features/email-uploads/switch'
import { libraryScratchOn } from '@/features/email-build/scratch-switch'
import { inboxConfig } from '@/features/inbox/config'
import { journeySaveOn, journeyTurnOnOn } from '@/features/journey/built'
import { klaviyoOneKey, klaviyoWritesUnlocked } from '@/lib/env/server'
import { strategyAgentsOn } from '@/features/strategy/agents'
import { paymentsSetup, type PaymentsSetup } from '@/lib/providers/payments'

type Env = Record<string, string | undefined>

/** One live switch as the admin Operations page shows it. */
export type LiveSwitch = {
  label: string
  /** on: live; off: fake or sample; attention: set, but it cannot work. */
  state: 'on' | 'off' | 'attention'
  /** Set where the app cannot look: its state is not known. */
  unseen?: true
  /** What it does now and, when off, what turns it on. Never a value. */
  detail: string
}

/** GROS-CREDITS-001: buying GROS credits by card. */
const buying: Record<PaymentsSetup['mode'], Omit<LiveSwitch, 'label'>> = {
  live: {
    state: 'on',
    detail: 'On: stores buy GROS credits by card on Stripe.'
  },
  test: {
    state: 'attention',
    detail:
      'Stripe is in test mode: only a super admin who owns a store can try buying, with a test card. Use the live key and its webhook secret to open it to stores.'
  },
  fake: { state: 'off', detail: 'Off: sample payments, no card is charged.' },
  off: {
    state: 'off',
    detail:
      'Off: stores cannot buy GROS credits. Set STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET.'
  }
}

/** KLV-LOCK-001: whether GROS may change anything in Klaviyo, and where. */
function writing(env: Env): LiveSwitch {
  const label = 'Klaviyo writing'
  const one = klaviyoOneKey(env)
  if (klaviyoWritesUnlocked(env))
    return {
      label,
      state: 'on',
      detail: 'Open for every connected store (KLAVIYO_WRITE_LOCK=unlocked).'
    }
  if (one)
    return {
      label,
      state: 'on',
      detail: `Open for the flows of one Klaviyo key only: ${one.start}…${one.end}. Everything else, and every other store, is locked.`
    }
  return env.KLAVIYO_WRITE_LOCK?.trim() &&
    !['locked', 'off'].includes(env.KLAVIYO_WRITE_LOCK)
    ? {
        label,
        state: 'attention',
        detail:
          'Locked for every store: GROS cannot read KLAVIYO_WRITE_LOCK. For one key it looks like this, with the key as Settings shows it and no spaces: only:pk_ABCDE••••••••WXYZ. Never the whole key.'
      }
    : {
        label,
        state: 'off',
        detail: 'Locked for every store: GROS only reads Klaviyo.'
      }
}

/** FLOW-126: the two switches for the flows GROS builds. */
function flows(env: Env): LiveSwitch[] {
  const open = klaviyoWritesUnlocked(env) || !!klaviyoOneKey(env)
  const one = (
    label: string,
    on: boolean,
    does: string,
    name: string
  ): LiveSwitch =>
    !on
      ? {
          label,
          state: 'off',
          detail: `Off: owners do not see “${does}” on a flow GROS built. Set ${name}=on.`
        }
      : open
        ? {
            label,
            state: 'on',
            detail: `On: an owner can click “${does}” on a flow GROS built.`
          }
        : {
            label,
            state: 'attention',
            detail: `${name}=on, but Klaviyo writing is locked: “${does}” shows and changes nothing.`
          }
  return [
    one(
      'Flows into Klaviyo',
      journeySaveOn(env as NodeJS.ProcessEnv),
      'Save in Klaviyo as a draft',
      'JOURNEY_SAVE'
    ),
    one(
      'Turning flows on',
      journeyTurnOnOn(env as NodeJS.ProcessEnv),
      'Turn on',
      'JOURNEY_TURN_ON'
    )
  ]
}

/**
 * OPS-LIVE: the switches that make GROS work on a real brand, as this
 * server sees them (the live app's Vercel settings), in plain words for
 * the owner. Read from the same helpers the app uses, so the page says
 * what the app does. Never shows a secret: only whether it is
 * set, and which key writing is open for, masked as in Settings. `SCHEDULED_JOBS_ENABLED` is a GitHub setting the app cannot
 * read, so it is named, not judged.
 */
export function liveSwitches(env: Env = process.env): LiveSwitch[] {
  const copy = aiSetup('copy', env as NodeJS.ProcessEnv)
  const plan = aiSetup('plan', env as NodeJS.ProcessEnv)
  const live = copy.provider !== 'fake' && copy.ready
  const model = (s: typeof copy) => ('model' in s ? s.model : '?')
  const ai: LiveSwitch = live
    ? {
        label: 'Real AI',
        state: 'on',
        detail: `On: ${copy.provider === 'gemini' ? 'Gemini' : 'OpenAI'} (writing ${model(copy)}, planning ${model(plan)}). Paid, within each brand’s GROS credits.`
      }
    : !copy.ready
      ? {
          label: 'Real AI',
          state: 'attention',
          detail:
            'A model is set that the app has no price for, so AI calls are refused. Set GEMINI_COPY_MODEL and the others to models in the price table, or remove them.'
        }
      : {
          label: 'Real AI',
          state: 'off',
          detail:
            'reason' in copy && copy.reason === 'fake_selected'
              ? 'Off: AI_DEFAULT_PROVIDER=fake forces the fake AI. Remove it to use the real key.'
              : 'Off: no GEMINI_API_KEY, so every agent uses the fake AI. Add a key with billing on.'
        }
  const agents = emailAgentsOn(env as NodeJS.ProcessEnv)
  const studio = designStudioOn(env)
  const inbox = inboxConfig(env)
  const draftsAsked = env.KLAVIYO_DRAFT_PUSH === 'live'
  const planning = strategyAgentsOn(env as NodeJS.ProcessEnv)
  const review = aiSetup('review', env as NodeJS.ProcessEnv)
  const planLive = [plan, review].every((s) => s.provider !== 'fake' && s.ready)
  const planLabel = 'AI team in “Plan next 15 days”'
  return [
    ai,
    agents && live
      ? {
          label: 'AI team in “Create email”',
          state: 'on',
          detail: 'On: the agents plan, write and check each email.'
        }
      : agents
        ? {
            label: 'AI team in “Create email”',
            state: 'attention',
            detail:
              'EMAIL_BUILD_AGENTS=on, but there is no real AI: emails are built by code only.'
          }
        : {
            label: 'AI team in “Create email”',
            state: 'off',
            detail:
              'Off: emails are built by code only. Set EMAIL_BUILD_AGENTS=on.'
          },
    // STR-LIVE-001: the same checks as `strategyAgentsFor`.
    planning && planLive && klaviyoMode(env) === 'live'
      ? {
          label: planLabel,
          state: 'on',
          detail:
            'On: the agents plan the 15 days from the brand’s real Klaviyo data.'
        }
      : planning
        ? {
            label: planLabel,
            state: 'attention',
            detail: planLive
              ? 'STRATEGY_AGENTS=on, but Klaviyo reading is off: plans are made by code only. Set KLAVIYO_MODE=live too.'
              : 'STRATEGY_AGENTS=on, but there is no real AI: plans are made by code only.'
          }
        : {
            label: planLabel,
            state: 'off',
            detail: 'Off: plans are made by code only. Set STRATEGY_AGENTS=on.'
          },
    studio && agents && live
      ? {
          label: 'Design studio',
          state: 'on',
          detail: 'On: designed emails are drawn by the design studio.'
        }
      : studio
        ? {
            label: 'Design studio',
            state: 'attention',
            detail:
              'DESIGN_STUDIO=on, but it needs the AI team and real AI too: coded blocks are used.'
          }
        : {
            label: 'Design studio',
            state: 'off',
            detail: 'Off: coded blocks only. Set DESIGN_STUDIO=on.'
          },
    // DES-ENGINE-002b2: Copy in "Use this design" copies the chosen design.
    libraryCopyOn(env)
      ? {
          label: 'Copy the chosen design',
          state: 'on',
          detail:
            'On: “Use this design” with Copy copies the chosen email’s design for the brand, section by section (the copying job runs where the scheduled jobs are on, SCHEDULED_JOBS_ENABLED).'
        }
      : {
          label: 'Copy the chosen design',
          state: 'off',
          detail:
            'Off: Copy follows the chosen email’s order with coded blocks. Set DESIGN_LIBRARY_COPY=on.'
        },
    // DES-ENGINE-003: the owner's own uploaded emails.
    uploadCopyOn(env)
      ? {
          label: 'Your own emails',
          state: 'on',
          detail:
            'On: owners can add their own emails (.html or .eml) on Competitors; the design copies job measures them (where the scheduled jobs are on, SCHEDULED_JOBS_ENABLED).'
        }
      : {
          label: 'Your own emails',
          state: 'off',
          detail:
            'Off: “Add your own email” is not shown and no upload is measured. Set DESIGN_UPLOAD_COPY=on.'
        },
    // DES-ENGINE-004b: Scratch builds from the whole block library.
    libraryScratchOn(env)
      ? {
          label: 'Scratch from the library',
          state: 'on',
          detail:
            'On: a Scratch email picks its sections from the block library (layouts captured from the Competitor inbox and your own emails) and is drawn in the brand’s look by the copying job (where the scheduled jobs are on, SCHEDULED_JOBS_ENABLED).'
        }
      : {
          label: 'Scratch from the library',
          state: 'off',
          detail:
            'Off: a Scratch email is drawn with the 20 coded blocks. Set DESIGN_LIBRARY_SCRATCH=on.'
        },
    klaviyoMode(env) === 'live'
      ? {
          label: 'Klaviyo reading',
          state: 'on',
          detail:
            'On: the brand’s real catalog, past emails and results are read.'
        }
      : {
          label: 'Klaviyo reading',
          state: 'off',
          detail:
            'Off: sample Klaviyo data, no real account is read. Set KLAVIYO_MODE=live.'
        },
    writing(env),
    draftPushLive(env) && klaviyoWritesUnlocked(env)
      ? {
          label: 'Klaviyo drafts',
          state: 'on',
          detail:
            'On: a created email lands in the brand’s Klaviyo as a draft, never scheduled or sent.'
        }
      : draftPushLive(env) && klaviyoOneKey(env)
        ? {
            label: 'Klaviyo drafts',
            state: 'off',
            detail:
              'Campaign drafts stay locked for every store while writing is open for one key only.'
          }
        : draftPushLive(env)
          ? {
              label: 'Klaviyo drafts',
              state: 'attention',
              detail:
                'KLAVIYO_DRAFT_PUSH=live, but Klaviyo writing is locked (KLV-LOCK-001): no draft is written. Set KLAVIYO_WRITE_LOCK=unlocked only when the owner decides.'
            }
          : draftsAsked
            ? {
                label: 'Klaviyo drafts',
                state: 'attention',
                detail:
                  'KLAVIYO_DRAFT_PUSH=live, but Klaviyo reading is off: no draft is written. Set KLAVIYO_MODE=live too.'
              }
            : {
                label: 'Klaviyo drafts',
                state: 'off',
                detail:
                  'Off: sample drafts only. Set KLAVIYO_DRAFT_PUSH=live (with KLAVIYO_MODE=live).'
              },
    ...flows(env),
    // SHOPIFY-ACCESS: both ways of connecting; only a pressed button makes a code.
    shopifyMode(env) === 'live'
      ? {
          label: 'Shopify reading',
          state: 'on',
          detail: `On: owners connect their Shopify store with its own key${signInConfig(env) ? ' or by signing in' : ''}. GROS reads it, and adds a discount code only when an owner presses the button. Stock, prices and codes are checked every hour where the scheduled jobs are on (SCHEDULED_JOBS_ENABLED).${signInConfig(env) ? '' : ' Signing in with Shopify waits for Shopify’s early access (SHOPIFY_SIGN_IN=on).'}`
        }
      : {
          label: 'Shopify reading',
          state: 'off',
          detail:
            'Off: no Shopify store can be connected. Set SHOPIFY_MODE=live.'
        },
    env.SITE_READER_MODE === 'live'
      ? {
          label: 'Website reading',
          state: 'on',
          detail: 'On: onboarding reads the brand’s real website and reviews.'
        }
      : {
          label: 'Website reading',
          state: 'off',
          detail:
            'Off: onboarding reads the sample site. Set SITE_READER_MODE=live.'
        },
    inbox.ready && inbox.transport.kind === 'gmail_imap'
      ? {
          label: 'Competitor inbox',
          state: 'on',
          detail: 'On: competitors’ newsletters are read from the Gmail inbox.'
        }
      : inbox.ready
        ? {
            label: 'Competitor inbox',
            state: 'off',
            detail:
              'Off: the sample inbox. Set INBOX_IMAP_USER and INBOX_IMAP_APP_PASSWORD.'
          }
        : {
            label: 'Competitor inbox',
            state: 'attention',
            detail: `Not working: ${inbox.reason}`
          },
    { label: 'Buying credits', ...buying[paymentsSetup(env).mode] },
    {
      label: 'Background jobs',
      state: 'off',
      unseen: true,
      detail:
        'Set in GitHub, not here: the repository variable SCHEDULED_JOBS_ENABLED=true runs reading, results and learning. The app cannot see it.'
    }
  ]
}

/** The switches the admin Klaviyo health page shows, in this order. */
export const klaviyoSwitchLabels = [
  'Klaviyo reading',
  'Klaviyo writing',
  'Klaviyo drafts',
  'Flows into Klaviyo',
  'Turning flows on'
]

/** ADM-KLAVIYO: the Klaviyo switches only (a test keeps the labels in step). */
export function klaviyoSwitches(env: Env = process.env): LiveSwitch[] {
  const all = liveSwitches(env)
  return klaviyoSwitchLabels.flatMap((label) =>
    all.filter((s) => s.label === label)
  )
}
