import 'server-only'
import { ruleOffer } from '@/features/brand-rules/rules'
import { storeCodes } from '@/features/shopify/make-code'
import { codeOffer } from './code-offer'
import {
  closedClash,
  closedHelp,
  closedOffer,
  type ClosedHeard
} from './closed-offer'
import { logger } from '@/lib/logger'
import { dateOffer } from './date-offer'
import { readClosedDays } from '@/features/holidays/closed-days'
import { rulesForChat } from '@/features/brand-rules/store'
import { readAnswer } from './answer'
import { figmaBackendEnabled } from '@/features/figma-design/runtime'
import { requestNativeDesign } from '@/features/figma-design/prepare'
import { checkedWork } from './work-contract'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import {
  SupabaseMemoryStore,
  SupabaseRunLog
} from '@/features/agents/supabase-stores'
import { SupabaseBudgetLedger } from '@/features/ai/budget-ledger'
import { runAi } from '@/features/ai/run'
import { aiSetup, cappedAiEnv } from '@/features/ai/setup'
import { runAgent, type AiCall } from '@/features/agents/runtime'
import { localDateTime } from '@/lib/local-time'
import { finalAnswer, grosAgent, startWith } from './agent'
import { checkpointSchema, emptyCheckpoint } from './agent-contract'
import { databaseGrosTools, toolLabels, type GrosTools } from './tools'
import {
  turnRpc,
  claimedTurnSchema,
  saveTurn,
  priorGrosEvidence
} from './turn-store'
import { hisMessages, relativeDays } from './owner-words'
import { persistWorkProposal } from './work-store'
import { loadGrosFiles } from './file-store'
import { runReplica } from '@/features/email-replica/run'
import { ReplicaSourceError } from '@/features/email-replica/source'
import { unpackQuestion } from './message-context'
import { privateChat } from './store-reads'
import { isSendChat } from '@/features/campaign-workspace/send-brief'
import { chatTier, deepChatEnv } from './model-route'

/**
 * The closed days under a reply: the button, the help line or nothing. It is
 * an extra, so a mistake in it never costs him the reply.
 */
function closedUnder(
  heard: ClosedHeard | undefined,
  said: Parameters<typeof closedOffer>[1]
) {
  try {
    return closedOffer(heard, said) ?? (closedHelp(heard, said) ? 'help' : null)
  } catch (error) {
    logger.error('GROS could not read the closed days under a reply', {
      error: error instanceof Error ? error.message : 'unknown'
    })
    return null
  }
}

export async function runGrosTurn(
  db: SupabaseClient<Database>,
  id: string,
  options: {
    ai?: AiCall
    tools?: GrosTools
    now?: () => number
    replicate?: typeof runReplica
    /** The model for hard steps; defaults to Sonnet when configured. */
    deepAi?: AiCall
    /** Reads the brand/offers/campaigns snapshot given to every step. */
    snapshot?: () => Promise<unknown>
  } = {}
) {
  const now = options.now ?? Date.now
  const until = now() + 100000
  const claim = await turnRpc(db)('claim_gros_turn', { turn: id })
  if (claim.error || !claim.data) return
  const turn = claimedTurnSchema.parse(claim.data)
  let checkpoint =
    checkpointSchema.safeParse(turn.checkpoint).data ?? emptyCheckpoint()
  const finishError = async (message: string) =>
    saveTurn(db, turn, checkpoint, 'Reply paused', {
      answer: message,
      failed: true
    })
  try {
    const nativeDesignEnabled = checkpoint.replica
      ? await figmaBackendEnabled(db, turn.tenant)
      : false
    const setup = aiSetup(grosAgent.purpose)
    if (
      !options.ai &&
      !(checkpoint.replica && nativeDesignEnabled) &&
      (!setup.ready || setup.provider === 'fake')
    ) {
      await finishError(
        'The AI assistant is not connected to a model yet. Your question is saved. Ask your workspace administrator to finish the AI connection, then send it again.'
      )
      return
    }
    const tenant = await db
      .from('tenants')
      .select('timezone')
      .eq('id', turn.tenant)
      .single()
    if (tenant.error) throw new Error('workspace_unavailable')
    const timezone = tenant.data.timezone || 'UTC'
    const ledger = new SupabaseBudgetLedger(db)
    const ungroupedAi =
      options.ai ??
      ((call) =>
        runAi(call, {
          ledger,
          env: cappedAiEnv(call.purpose, process.env, 60000)
        }))
    // A conversation can choose the reference builder after its first read.
    // Count that preparation and its eventual writer under the same durable
    // turn identity, without changing the recorded agent/purpose category.
    const ai: AiCall = (call) =>
      ungroupedAi({
        ...call,
        budgetGroup: { kind: 'reference-email', id: turn.id }
      })
    // GROS-CHAT-014: hard steps (analysis, audits, strategy, plans) use
    // Claude Sonnet; everything else stays on the cheap copy model. A Sonnet
    // step that fails falls back to the cheap model when time remains, so
    // the owner still gets an answer.
    const deepEnv = options.ai ? null : deepChatEnv()
    const deepUngrouped: AiCall | null =
      options.deepAi ??
      (deepEnv
        ? (call) =>
            runAi(call, {
              ledger,
              env: cappedAiEnv(call.purpose, deepEnv, 50000),
              // Sonnet, not the design model.
              claudePreparation: true
            })
        : null)
    const deepAi: AiCall | null = deepUngrouped
      ? async (call) => {
          const result = await deepUngrouped({
            ...call,
            budgetGroup: { kind: 'reference-email', id: turn.id }
          })
          if (
            result.ok ||
            result.code === 'cap_reached' ||
            now() + 40000 >= until
          )
            return result
          return ai(call)
        }
      : null
    if (checkpoint.replica && nativeDesignEnabled) {
      const request = checkpoint.replica.request
      const native = await requestNativeDesign(
        db,
        {
          tenantId: turn.tenant,
          actorId: turn.actor,
          kind: 'chat',
          id: turn.id,
          revision: 1
        },
        {
          ...(request.source === 'library'
            ? { referenceId: request.id }
            : { attachment: { id: request.id, chatId: turn.chat } }),
          subject: request.title
        }
      )
      if (native.kind === 'blocked') {
        await finishError(native.message)
        return
      }
      if (native.kind === 'waiting') {
        await saveTurn(db, turn, checkpoint, native.message, { release: true })
        return
      }
      const draft = native.result.draft
      const work = await persistWorkProposal(
        db,
        turn,
        checkedWork({
          kind: 'email',
          title: draft.subject,
          summary: 'Designed in Figma with the saved brand workspace.',
          content: [
            `Format: Designed email`,
            `Subject: ${draft.subject}`,
            `Preheader: ${draft.preview}`,
            `Figma: ${native.result.figma.url}`,
            'The completed native design is saved with this conversation.'
          ].join('\n\n'),
          steps: []
        })
      )
      checkpoint.replica = null
      await saveTurn(db, turn, checkpoint, 'Figma design ready', {
        answer: JSON.stringify(
          finalAnswer(
            {
              message:
                'Your Figma design is ready to review in GROS. Nothing has been sent.',
              tools: [],
              followUps: ['Refine this design'],
              draft: null,
              proposal: null,
              actions: []
            },
            checkpoint,
            work
          )
        )
      })
      return
    }
    if (checkpoint.replica) {
      if (checkpoint.replica.inFlight) {
        await finishError(
          'The previous replication request has an unknown outcome and was not repeated. Start a new request to rebuild the reference.'
        )
        return
      }
      const progress = { ...checkpoint.replica }
      checkpoint.replica = { ...progress, inFlight: true }
      await saveTurn(
        db,
        turn,
        checkpoint,
        progress.attempt
          ? 'Refining the reference replica'
          : 'Rebuilding the reference with your brand DNA'
      )
      try {
        const result = await (options.replicate ?? runReplica)(
          db,
          {
            tenant: turn.tenant,
            chat: turn.chat,
            turn: turn.id,
            progress
          },
          {
            ai,
            memory: new SupabaseMemoryStore(db),
            log: new SupabaseRunLog(db)
          }
        )
        if (result.kind === 'repair') {
          checkpoint.replica = result.progress
          await saveTurn(
            db,
            turn,
            checkpoint,
            'Correcting the replica after brand and email checks',
            { release: true }
          )
          return
        }
        if (result.kind === 'blocked') {
          checkpoint.replica = null
          await finishError(result.message)
          return
        }
        // Persist the complete checked design before publishing its review link.
        const work = await persistWorkProposal(db, turn, result.proposal)
        checkpoint.replica = null
        await saveTurn(db, turn, checkpoint, 'Reference replica ready', {
          answer: JSON.stringify(
            finalAnswer(
              {
                message:
                  'Your reference has been rebuilt with your brand DNA, catalog imagery and fresh copy. Open the saved email to review it. The layout has not yet been checked with a rendered visual comparison.',
                tools: [],
                followUps: ['Refine this email design'],
                draft: null,
                proposal: null,
                actions: []
              },
              checkpoint,
              work
            )
          )
        })
      } catch (error) {
        checkpoint.replica = null
        await finishError(
          error instanceof ReplicaSourceError
            ? error.message
            : 'The reference replica could not be completed. Your request is saved. Try again with a full-length screenshot or another library reference.'
        )
      }
      return
    }
    const { message: question, context: campaignContext } = unpackQuestion(
      turn.question
    )
    const latestHistory = turn.history.at(-1)
    const history =
      latestHistory?.role === 'user' && latestHistory.body === turn.question
        ? turn.history.slice(0, -1)
        : turn.history
    const tools =
      options.tools ??
      databaseGrosTools(db, turn.tenant, {
        question,
        chat: turn.chat,
        actor: turn.actor,
        timezone
      })
    const priorEvidence = await priorGrosEvidence(db, turn)
    const files = turn.hasFiles ? await loadGrosFiles(db, turn.id) : undefined
    // Ground the reply in the brand's own facts without spending a model
    // step on the workspace tool. Read once per worker run; a failed read
    // only leaves it out.
    const workspace = await workspaceSnapshot(
      options.snapshot ??
        (options.tools
          ? undefined
          : async () =>
              (
                await tools.execute({
                  name: 'workspace',
                  question: null,
                  id: null
                })
              ).data)
    )
    // BRAND-RULES-001: what he has, turned down or was offered before.
    const { rules, turnedDown } = await rulesForChat(db, {
      tenantId: turn.tenant,
      userId: turn.actor
    })
    // GROS-PRIV-002: what he turned down can come from another, private chat.
    // The model hears it only where nobody else reads the reply; code drops
    // the same rule everywhere (`known`).
    const tellTurnedDown =
      turnedDown.length > 0 &&
      (await privateChat(db, {
        tenant: turn.tenant,
        actor: turn.actor,
        chat: turn.chat,
        timezone
      }).catch(() => false))
    const offered = history.flatMap(
      (m) => (m.role === 'user' ? null : readAnswer(m.body)?.rule?.rule) ?? []
    )
    while (checkpoint.steps < 8 && now() + 30000 < until) {
      if (!checkpoint.pendingTools.length) {
        // Leave time to persist a slow model's decision before the slice ends.
        if (now() + 65000 >= until) break
        const result = await runAgent(
          {
            ...grosAgent,
            // Account evidence needs interpretation; simple drafting keeps
            // the faster minimum-reasoning path.
            reasoningEffort:
              checkpoint.observations.length ||
              priorEvidence.length ||
              history.some((message) => message.role === 'assistant')
                ? 'low'
                : grosAgent.reasoningEffort
          },
          {
            question,
            history,
            campaignContext,
            localTime: localDateTime(new Date(now()).toISOString(), timezone),
            timezone,
            checkpoint,
            priorEvidence,
            campaign: turn.campaign,
            workspace,
            attachments: files?.files,
            images: files?.images,
            ...(tellTurnedDown ? { rules_turned_down: turnedDown } : {})
          },
          {
            tenantId: turn.tenant,
            industry: null,
            callerKey: `turn:${turn.id}:${checkpoint.steps}`,
            memory: new SupabaseMemoryStore(db),
            log: new SupabaseRunLog(db),
            ai:
              deepAi &&
              checkpoint.steps < 5 &&
              chatTier({
                question,
                campaignContext,
                observations: checkpoint.observations,
                priorEvidence: priorEvidence.map((p) => p.observation),
                hasTable: files?.files.some((file) =>
                  /csv|tab-separated/i.test(file.mediaType)
                )
              }) === 'deep'
                ? deepAi
                : ai
          }
        )
        if (!result.ok) {
          if (
            ['unavailable', 'timeout'].includes(result.code) &&
            checkpoint.steps < 7
          ) {
            checkpoint.steps++
            await saveTurn(
              db,
              turn,
              checkpoint,
              'The AI provider is busy; retrying with saved findings',
              { release: true }
            )
            return
          }
          await finishError(
            result.code === 'cap_reached'
              ? 'There are not enough GROS credits for this right now. Your question is saved. The owner can check Credits in Settings, then send it again.'
              : 'The assistant could not finish this reply just now. Your question is saved. Try again in a new message.'
          )
          return
        }
        checkpoint = { ...checkpoint, steps: checkpoint.steps + 1 }
        // CAMP-SEND-001: this chat prepares one email with the app's own cards,
        // so a reply here never saves separate work.
        const decision = isSendChat(campaignContext)
          ? {
              ...result.output,
              draft: null,
              proposal: null,
              replica: null,
              actions: [],
              open: [],
              code: null,
              event: null,
              closed: null
            }
          : result.output
        if (decision.replica) {
          checkpoint.replica = {
            request: decision.replica,
            attempt: 0,
            inFlight: false,
            digest: null,
            candidate: null,
            issues: []
          }
          checkpoint.pendingTools = []
          await saveTurn(
            db,
            turn,
            checkpoint,
            'Preparing the reference replication agent',
            { release: true }
          )
          return
        }
        if (!decision.tools.length || checkpoint.steps === 8) {
          if (decision.tools.length) {
            await finishError(
              'This investigation needs more work than fits in one reply. Try narrowing the date range or ask about one campaign, flow or metric.'
            )
            return
          }
          // A model may return the inline email without the optional proposal.
          // Persist that typed draft too, before exposing any saved-work link.
          const draft = decision.draft
          const proposal =
            decision.proposal ??
            (draft
              ? {
                  kind: 'email' as const,
                  title:
                    draft.title.trim().length >= 2
                      ? draft.title.trim()
                      : 'Email draft',
                  summary: 'Email copy with subject, preview text and body.',
                  content: `## Subject\n\n${draft.subject}\n\n## Preview text\n\n${draft.preview}\n\n## Body\n\n${draft.body}`,
                  steps: []
                }
              : undefined)
          const work = proposal
            ? await persistWorkProposal(db, turn, proposal)
            : undefined
          // GROS-SMART-002, 008 and 011: only what he typed himself is offered.
          const his =
            decision.code || decision.event || decision.closed
              ? await hisMessages(db, turn)
              : []
          const canMake =
            !!decision.code?.make &&
            (await storeCodes(db, turn.tenant).catch(() => 'off')) === 'make'
          const today = localDateTime(
            new Date(now()).toISOString(),
            timezone
          ).slice(0, 10)
          // "Next Friday" counts from the message he sent now.
          const justSaid = his.at(-1) === question
          const closedSaid = { messages: his, today, now: justSaid }
          // A month plan names what it puts on days he is closed.
          const clash =
            decision.campaignUi?.type === 'plan'
              ? closedClash(
                  decision.campaignUi.campaigns,
                  await readClosedDays(db, turn.tenant, today).catch(() => [])
                )
              : null
          await saveTurn(db, turn, checkpoint, 'Reply ready', {
            answer: JSON.stringify(
              finalAnswer(
                clash
                  ? {
                      ...decision,
                      // First, because the end of a long reply can be cut.
                      message: startWith(clash, decision.message)
                    }
                  : decision,
                {
                  ...checkpoint,
                  observations: [
                    ...priorEvidence.map(({ checkedAt, observation }) => ({
                      ...observation,
                      label: `${observation.label} (checked ${checkedAt.slice(0, 10)})`
                    })),
                    ...checkpoint.observations
                  ].slice(-12)
                },
                work,
                ruleOffer(decision.rule, {
                  latest: question,
                  earlier: history
                    .filter((m) => m.role === 'user')
                    .map((m) => unpackQuestion(m.body).message),
                  known: [
                    ...rules.map((r) => r.rule),
                    ...turnedDown,
                    ...offered
                  ]
                }),
                codeOffer(decision.code, { messages: his, today, canMake }),
                dateOffer(decision.event, {
                  messages: his,
                  today,
                  relative: justSaid ? relativeDays(question, today) : []
                }),
                closedUnder(decision.closed, closedSaid)
              )
            )
          })
          return
        }
        checkpoint.pendingTools = [...decision.tools]
      }
      for (const tool of [...checkpoint.pendingTools]) {
        const prior = checkpoint.observations.find(
          (o) => JSON.stringify(o.tool) === JSON.stringify(tool)
        )
        if (prior) {
          checkpoint.pendingTools.shift()
          continue
        }
        if (checkpoint.observations.length >= 12) {
          checkpoint.pendingTools = []
          break
        }
        if (now() + 40000 >= until) {
          await saveTurn(db, turn, checkpoint, 'Continuing the investigation', {
            release: true
          })
          return
        }
        if (tool.name === 'analytics') {
          if (checkpoint.analyticsCalls >= 2) {
            checkpoint.observations.push({
              tool,
              label: 'Klaviyo analytics limit',
              data: {
                error:
                  'Two analytics questions have already run. Answer using available evidence or ask a focused follow-up.'
              }
            })
            checkpoint.pendingTools.shift()
            continue
          }
          checkpoint.analyticsCalls++
        }
        // Persist intent before a billable tool call. A lost response is not
        // replayed automatically after recovery (read-only may still cost).
        const index = checkpoint.observations.length
        checkpoint.observations.push({
          tool,
          label: toolLabels[tool.name],
          data: {
            error:
              'The previous request outcome is unknown. Do not repeat this tool automatically.'
          }
        })
        checkpoint.pendingTools.shift()
        await saveTurn(
          db,
          turn,
          checkpoint,
          `Checking ${toolLabels[tool.name].toLowerCase()}`
        )
        checkpoint.observations[index] = await tools.execute(tool)
        await saveTurn(db, turn, checkpoint, 'Reviewing the findings')
      }
    }
    await saveTurn(db, turn, checkpoint, 'Continuing the investigation', {
      release: true
    })
  } catch {
    await finishError(
      'The assistant lost access to part of this investigation. Your question and completed work are saved. Send a new message to try again.'
    ).catch(() => undefined)
  }
}

/** The workspace snapshot. The workspace tool already bounds its own size;
 * this is a second guard. A failed or oversized read is left out and the
 * model can still call the tool. */
export async function workspaceSnapshot(
  read: (() => Promise<unknown>) | undefined
) {
  if (!read) return undefined
  try {
    const data = await read()
    if (!data || typeof data !== 'object' || 'error' in data) return undefined
    const value = data as Record<string, unknown>
    const fitted = Array.isArray(value.campaigns)
      ? { ...value, campaigns: value.campaigns.slice(0, 15) }
      : value
    return JSON.stringify(fitted).length <= 12000 ? fitted : undefined
  } catch {
    return undefined
  }
}
