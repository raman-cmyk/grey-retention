import type { Route } from 'next'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Card, Tile } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { SelectField } from '@/features/admin/fields'
import { PromptEditor } from './prompt-editor'
import { savePrompt, usePrompt } from './actions'
import { dollars } from './money'
import { CostAmount, costNotes } from './cost-amount'
import type { AgentEntry, AgentStage } from './agents'
import type { AiUsage, PromptVersions, Prompts } from './data'
import { AdminTable, ClosedForm, NotOpened, Two, day, moment } from './ui'

/**
 * ADM-PROMPTS (owner pick 11): every GROS agent with its model tier and
 * instructions. A super admin edits the instructions, keeps every version,
 * goes back to any of them or to the code, and picks the tier (so the
 * model) each agent runs on. The model of each tier is a Vercel setting.
 */
export type Tier = 'label' | 'copy' | 'plan' | 'review'
export type TierModel = {
  tier: Tier
  provider: string
  model: string
  setting: string
  /** False when the configured model is not in the price list. */
  ready: boolean
}

export const tierWords: Record<Tier, string> = {
  label: 'Labels',
  copy: 'Writing',
  plan: 'Planning',
  review: 'Checking'
}
const tierHelp: Record<Tier, string> = {
  label: 'Fast and cheap: tags and labels.',
  copy: 'Words for emails and chat.',
  plan: 'The hardest thinking, done rarely.',
  review: 'Judging work and second tries.'
}

type Active = Prompts['active'][number]
type AgentUse = AiUsage['byAgent'][number]

/** What runs for this agent now: its edit (when it fits the code) or code. */
export function inUse(entry: AgentEntry, active: Active | undefined) {
  const fits = !!active && active.codeVersion === entry.codeVersion
  return {
    edit: fits ? active : null,
    stale: active && !fits ? active : null,
    tier: (!entry.tierFixed && fits && active?.purpose) || entry.purpose
  }
}

const modelOf = (tiers: TierModel[], tier: Tier) => {
  const t = tiers.find((x) => x.tier === tier)
  return t ? (t.provider === 'fake' ? 'Fake answers' : t.model) : 'Unknown'
}

function source(entry: AgentEntry, active: Active | undefined) {
  if (!entry.instructions) return <Two main="Built per email" />
  if (entry.locked) return <Two main="Same as Design critic" />
  const u = inUse(entry, active)
  if (u.edit)
    return (
      <Two
        main={`Edit ${u.edit.n}`}
        sub={`${u.edit.by ?? 'An admin'}, ${day(u.edit.updatedAt)}`}
      />
    )
  if (u.stale)
    return (
      <Two main="In code" sub={`Edit ${u.stale.n} stopped: code changed`} />
    )
  return <Two main="In code" />
}

function ModelsCard({ tiers }: { tiers: TierModel[] }) {
  return (
    <Card label="Models">
      <div className="flex flex-col gap-[var(--space-6)]">
        <div className="flex flex-col gap-[var(--space-1)]">
          <h2 className="type-heading">Models</h2>
          <p className="type-body text-[var(--stone)]">
            Each agent runs on one of four tiers. Choose an agent&apos;s tier on
            its page. A tier&apos;s model is a Vercel setting.
          </p>
        </div>
        <AdminTable
          label="Model per tier"
          empty="No tiers."
          columns={[
            { label: 'Tier', width: 'minmax(0,2fr)' },
            { label: 'Model', width: 'minmax(0,2fr)' },
            { label: 'Provider' },
            { label: 'Vercel setting', width: 'minmax(0,2fr)' }
          ]}
          rows={tiers.map((t) => ({
            key: t.tier,
            cells: [
              <Two key="t" main={tierWords[t.tier]} sub={tierHelp[t.tier]} />,
              t.provider === 'fake' ? 'Fake answers (no AI cost)' : t.model,
              t.provider === 'fake' ? 'Fake' : t.provider,
              <code key="s" className="type-caption">
                {t.setting}
              </code>
            ]
          }))}
        />
      </div>
    </Card>
  )
}

export function filterPromptEntries(
  entries: AgentEntry[],
  query: string,
  stage: string
) {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  return entries.filter(
    (entry) =>
      (!stage || entry.stage === stage) &&
      words.every((word) =>
        [
          entry.label,
          entry.key,
          entry.does,
          entry.stage,
          entry.instructions,
          entry.guide?.when,
          entry.guide?.output,
          ...(entry.guide?.inputs ?? [])
        ]
          .filter(Boolean)
          .join(' ')
          .toLocaleLowerCase()
          .includes(word)
      )
  )
}

/** The agents list with tiers, instructions in use, and 30 days of runs. */
export function PromptsScreen({
  tiers,
  entries,
  stages,
  prompts,
  usage,
  query = '',
  stage = ''
}: {
  tiers: TierModel[]
  entries: AgentEntry[]
  stages: AgentStage[]
  prompts: Prompts | null
  usage: AiUsage | null
  query?: string
  stage?: string
}) {
  if (!prompts) return <NotOpened what="Prompts" href="/admin/prompts" />
  const usageAvailable = usage?.accounting?.version === 1
  const active = new Map(prompts.active.map((a) => [a.agent, a]))
  const runs = new Map<string, AgentUse>(
    (usage?.byAgent ?? []).map((a) => [a.agent, a])
  )
  const shownEntries = filterPromptEntries(entries, query, stage)
  return (
    <>
      <Card label="Prompt library">
        <div className="flex flex-col gap-[var(--space-6)]">
          <div className="flex flex-col gap-[var(--space-1)]">
            <h2 className="sr-only">Prompt library</h2>
            <p className="type-body text-[var(--stone)]">
              Metered calls cover the last 30 days, all stores. Usage cost is
              calculated from provider tokens; unconfirmed amounts and
              unclassified history are separate. These are not provider
              invoices.
              {prompts.super
                ? ''
                : ' Only a super admin can change instructions.'}
            </p>
            {!usageAvailable ? (
              <p role="status" className="type-body text-[var(--stone)]">
                Cost reporting is unavailable.{' '}
                <Link href="/admin/prompts" className="underline">
                  Try again
                </Link>
              </p>
            ) : null}
          </div>
          {usageAvailable && usage?.accounting ? (
            <div className="grid gap-[var(--space-3)] md:grid-cols-3">
              <Tile
                label="Usage cost"
                value={
                  usage.accounting.knownCalls === 0 &&
                  usage.accounting.calls > 0
                    ? 'Unknown'
                    : dollars(usage.accounting.usageMicro)
                }
              />
              <Tile
                label="Unconfirmed"
                value={dollars(usage.accounting.estimatedMicro)}
              />
              <Tile
                label="Unclassified history"
                value={dollars(usage.accounting.unclassifiedMicro)}
              />
            </div>
          ) : null}
          <form
            action="/admin/prompts"
            method="get"
            role="search"
            aria-label="Search prompt library"
            className="grid items-end gap-[var(--space-3)] md:grid-cols-[minmax(0,1fr)_260px_auto]"
          >
            <Field
              label="Search prompts"
              name="q"
              placeholder="Copywriting, competitors, brand, QA…"
              defaultValue={query}
              maxLength={120}
            />
            <SelectField
              label="Workflow"
              name="stage"
              defaultValue={stage}
              options={[
                { value: '', label: 'All workflows' },
                ...stages.map((value) => ({ value, label: value }))
              ]}
            />
            <button
              type="submit"
              className="type-body-strong h-[var(--control-sm)] rounded-[var(--radius-pill)] bg-[var(--forest)] px-[var(--space-6)] text-[var(--white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--forest)]"
            >
              Search
            </button>
          </form>
          {(query || stage) && (
            <p className="type-caption text-[var(--stone)]">
              {shownEntries.length} matching prompts.{' '}
              <Link
                href="/admin/prompts"
                className="text-[var(--forest)] underline"
              >
                Clear filters
              </Link>
            </p>
          )}
          {stages
            .filter((s) => shownEntries.some((e) => e.stage === s))
            .map((stage) => (
              <section
                key={stage}
                aria-label={stage}
                className="flex flex-col gap-[var(--space-3)]"
              >
                <h3 className="type-body-strong">{stage}</h3>
                <AdminTable
                  label={`${stage} agents`}
                  empty="No agents."
                  columns={[
                    { label: 'Agent', width: 'minmax(0,3fr)' },
                    { label: 'Tier', width: 'minmax(0,2fr)' },
                    { label: 'Instructions', width: 'minmax(0,2fr)' },
                    { label: 'Metered calls' },
                    { label: 'Usage cost', width: 'minmax(0,2fr)' },
                    { label: '', width: '96px' }
                  ]}
                  rows={shownEntries
                    .filter((e) => e.stage === stage)
                    .map((e) => {
                      const a = active.get(e.key)
                      const tier = inUse(e, a).tier
                      const r = runs.get(e.key)
                      return {
                        key: e.key,
                        cells: [
                          <Two key="a" main={e.label} sub={e.does} />,
                          e.tierFixed ? (
                            <Two key="t" main="Set per call" sub="In code" />
                          ) : (
                            <Two
                              key="t"
                              main={tierWords[tier]}
                              sub={modelOf(tiers, tier)}
                            />
                          ),
                          <span key="i">{source(e, a)}</span>,
                          usageAvailable ? String(r?.runs ?? 0) : 'Unavailable',
                          <CostAmount
                            key="c"
                            amount={r}
                            available={usageAvailable}
                          />,
                          <Link
                            key="o"
                            href={`/admin/prompts/${e.key}` as Route}
                            className="type-body-strong text-[var(--forest)] underline"
                            aria-label={`Open ${e.label}`}
                          >
                            Open
                          </Link>
                        ]
                      }
                    })}
                />
              </section>
            ))}
        </div>
      </Card>
      <ClosedForm label="Models and technical settings" wide>
        <ModelsCard tiers={tiers} />
      </ClosedForm>
      <ClosedForm label="What is handled by code">
        <div className="type-body flex flex-col gap-[var(--space-3)] text-[var(--stone)]">
          <p>
            Revenue and audience calculations, send permissions, discount
            limits, allowed links, output validation, job retries and HTML
            assembly are code rules. They do not have hidden AI prompts.
          </p>
          <p>
            Popup template adaptation currently uses saved brand design values
            and HTML transformations. Performance learning also includes
            deterministic rules. The library covers the AI instruction
            templates; editing one does not change these code paths.
          </p>
        </div>
      </ClosedForm>
    </>
  )
}

function Instructions({ text }: { text: string }) {
  return (
    <pre className="type-body max-h-[560px] overflow-auto rounded-[var(--radius-md)] bg-[var(--mist)] p-[var(--space-5)] font-[inherit] break-words whitespace-pre-wrap text-[var(--ink)]">
      {text}
    </pre>
  )
}

/** One agent: what runs now, edit it, every saved version. */
export function PromptScreen({
  entry,
  versions,
  tiers,
  use,
  shown,
  usageAvailable = false
}: {
  entry: AgentEntry
  versions: PromptVersions | null
  tiers: TierModel[]
  use: AgentUse | null
  usageAvailable?: boolean
  /** The version number asked for with ?v=, to read its text. */
  shown: number | null
}) {
  const here = `/admin/prompts/${entry.key}` as Route
  if (!versions) return <NotOpened what={entry.label} href={here} />
  const activeRow = versions.versions.find((v) => v.id === versions.activeId)
  const active = activeRow
    ? {
        agent: entry.key,
        versionId: activeRow.id,
        n: activeRow.n,
        codeVersion: activeRow.codeVersion,
        purpose: activeRow.purpose,
        updatedAt: activeRow.at,
        by: activeRow.by
      }
    : undefined
  const u = inUse(entry, active)
  const running = u.edit ? (activeRow?.instructions ?? '') : entry.instructions
  const picked =
    shown !== null ? versions.versions.find((v) => v.n === shown) : null
  const canEdit = versions.super && !entry.locked && !!entry.instructions
  const inUseId = versions.activeId ?? ''
  return (
    <>
      <Card label={entry.label}>
        <div className="flex flex-col gap-[var(--space-6)]">
          <div className="flex flex-wrap items-start justify-between gap-[var(--space-4)]">
            <div className="flex flex-col gap-[var(--space-1)]">
              <h2 className="type-heading">{entry.label}</h2>
              <p className="type-body text-[var(--stone)]">
                {entry.does} Part of {entry.stage.toLowerCase()}.
              </p>
            </div>
            <ButtonLink
              href="/admin/prompts"
              label="All prompts"
              kind="outline"
              size="row"
            />
          </div>
          <div className="grid grid-cols-2 gap-[var(--space-3)] lg:grid-cols-4">
            {entry.tierFixed ? (
              <Tile label="Tier" value="Set per call" />
            ) : (
              <Tile
                label={`Tier (${modelOf(tiers, u.tier)})`}
                value={tierWords[u.tier]}
              />
            )}
            <Tile
              label="Instructions"
              value={
                !entry.instructions
                  ? 'Built per email'
                  : u.edit
                    ? `Edit ${u.edit.n}`
                    : 'In code'
              }
            />
            <Tile label="Code version" value={entry.codeVersion} />
            <Tile
              label="Last 30 days"
              value={
                !usageAvailable
                  ? 'Unavailable'
                  : `${use?.runs ?? 0} metered calls · ${use?.knownCalls === 0 && use.runs > 0 ? 'unknown cost' : `${dollars(use?.costMicro ?? 0)} usage`}${costNotes(use ?? undefined) ? ` · ${costNotes(use ?? undefined)}` : ''}`
              }
            />
          </div>
          {entry.locked ? (
            <p className="type-body text-[var(--stone)]">{entry.locked}</p>
          ) : null}
          {u.stale ? (
            <p className="type-body text-[var(--ink)]">
              Edit {u.stale.n} was written for code version{' '}
              {u.stale.codeVersion}. The code is now {entry.codeVersion}, so the
              instructions in code run. Save an edit again to change them.
            </p>
          ) : null}
        </div>
      </Card>
      {entry.guide ? (
        <Card label="How this prompt works">
          <div className="flex flex-col gap-[var(--space-5)]">
            <h2 className="type-heading">How it works</h2>
            <dl className="grid gap-[var(--space-5)] lg:grid-cols-2">
              <div>
                <dt className="type-body-strong">When it runs</dt>
                <dd className="type-body mt-[var(--space-2)] text-[var(--stone)]">
                  {entry.guide.when}
                </dd>
              </div>
              <div>
                <dt className="type-body-strong">What it produces</dt>
                <dd className="type-body mt-[var(--space-2)] text-[var(--stone)]">
                  {entry.guide.output}
                </dd>
              </div>
              <div>
                <dt className="type-body-strong">Information it receives</dt>
                <dd>
                  <ul className="type-body mt-[var(--space-2)] list-inside list-disc text-[var(--stone)]">
                    {entry.guide.inputs.map((input) => (
                      <li key={input}>{input}</li>
                    ))}
                  </ul>
                </dd>
              </div>
              <div>
                <dt className="type-body-strong">Added for each run</dt>
                <dd className="type-body mt-[var(--space-2)] text-[var(--stone)]">
                  {entry.guide.context}
                </dd>
              </div>
            </dl>
            <ClosedForm label="Execution details" wide>
              <div className="flex flex-col gap-[var(--space-3)]">
                <p className="type-body text-[var(--stone)]">
                  Editable instructions → per-run context and task data →
                  configured model → output validation. Existing budget and
                  permission checks still apply. Saved changes reach future runs
                  within one minute; completed outputs are not regenerated.
                </p>
                {entry.guide.tracking && (
                  <p className="type-caption text-[var(--stone)]">
                    {entry.guide.tracking === 'job'
                      ? 'Usage is recorded by the worker/budget ledger, rather than as an independent agent-run total.'
                      : 'This variant shares learned rules and historical run logs. New metered costs are attributed to its own prompt key.'}
                  </p>
                )}
                {entry.maxOutputTokens && (
                  <p className="type-caption text-[var(--stone)]">
                    Maximum output: {entry.maxOutputTokens.toLocaleString('en')}{' '}
                    tokens · Temperature: {entry.temperature}
                  </p>
                )}
                <ul className="type-caption flex flex-col gap-[var(--space-2)]">
                  {entry.guide.sources.map((path) => (
                    <li key={path}>
                      <a
                        href={`https://github.com/raman-cmyk/grey-retention/blob/main/${path}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[var(--forest)] underline"
                      >
                        {path}
                      </a>
                    </li>
                  ))}
                </ul>
                {entry.schema && (
                  <details>
                    <summary className="type-body-strong cursor-pointer">
                      Validated output schema: {entry.schema.name}
                    </summary>
                    <Instructions
                      text={JSON.stringify(entry.schema.definition, null, 2)}
                    />
                  </details>
                )}
              </div>
            </ClosedForm>
          </div>
        </Card>
      ) : null}
      {running ? (
        <Card label="Instructions in use">
          <ActionAnswers>
            <div className="flex flex-col gap-[var(--space-5)]">
              <div className="flex flex-wrap items-start justify-between gap-[var(--space-4)]">
                <div className="flex flex-col gap-[var(--space-1)]">
                  <h2 className="type-heading">
                    {picked
                      ? `Version ${picked.n}`
                      : u.edit
                        ? `Instructions in use: edit ${u.edit.n}`
                        : 'Instructions in use: code'}
                  </h2>
                  <p className="type-body text-[var(--stone)]">
                    {picked
                      ? `Saved ${moment(picked.at)} by ${picked.by ?? 'an admin'}, for code ${picked.codeVersion}.`
                      : 'These are the editable base instructions. The workflow adds its task data and context for each run.'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-[var(--space-2)]">
                  {picked ? (
                    <ButtonLink
                      href={here}
                      label="Show the one in use"
                      kind="outline"
                      size="row"
                    />
                  ) : null}
                  {canEdit && u.edit && !picked ? (
                    <ActionButton
                      action={usePrompt}
                      label="Back to code"
                      kind="outline"
                      size="row"
                      fields={{
                        agent: entry.key,
                        codeVersion: entry.codeVersion,
                        version: '',
                        shown: inUseId
                      }}
                      confirm={`Use the ${entry.label}'s instructions in code from its next run? Your edits stay saved.`}
                    />
                  ) : null}
                </div>
              </div>
              <Instructions text={picked ? picked.instructions : running} />
              {u.edit && !picked && entry.instructions ? (
                <ClosedForm label="Compare with the code">
                  <Instructions text={entry.instructions} />
                </ClosedForm>
              ) : null}
              {canEdit && !picked ? (
                <ClosedForm label="Edit instructions" wide>
                  <ActionButton
                    action={savePrompt}
                    label="Save and use"
                    fields={{
                      agent: entry.key,
                      codeVersion: entry.codeVersion,
                      shown: inUseId
                    }}
                  >
                    <PromptEditor
                      key={inUseId || 'code'}
                      initial={running}
                      context={entry.guide?.context}
                    />
                    {entry.tierFixed ? (
                      <p className="type-body text-[var(--stone)]">
                        Its tier is set in code for each call, so only the
                        instructions change.
                      </p>
                    ) : (
                      <SelectField
                        label="Tier (which model runs it)"
                        name="purpose"
                        defaultValue={
                          u.edit?.purpose && u.edit.purpose !== entry.purpose
                            ? u.edit.purpose
                            : ''
                        }
                        options={[
                          {
                            value: '',
                            label: `Its own: ${tierWords[entry.purpose]} (${modelOf(tiers, entry.purpose)})`
                          },
                          ...(['label', 'copy', 'plan', 'review'] as const)
                            .filter((t) => t !== entry.purpose)
                            .map((t) => ({
                              value: t,
                              label: `${tierWords[t]} (${modelOf(tiers, t)})`,
                              disabled: !tiers.find((x) => x.tier === t)?.ready
                            }))
                        ]}
                      />
                    )}
                    <Field
                      label="What changed (shown in the admin log)"
                      name="note"
                      maxLength={300}
                    />
                  </ActionButton>
                </ClosedForm>
              ) : null}
            </div>
          </ActionAnswers>
        </Card>
      ) : null}
      {entry.instructions && !entry.locked ? (
        <Card label="Versions">
          <ActionAnswers>
            <div className="flex flex-col gap-[var(--space-6)]">
              <div className="flex flex-col gap-[var(--space-1)]">
                <h2 className="type-heading">Versions</h2>
                <p className="type-body text-[var(--stone)]">
                  Every saved edit, newest first (the last 50).
                  {versions.super
                    ? ' Use any version written for this code again.'
                    : ''}
                </p>
              </div>
              <AdminTable
                label="Saved versions"
                empty="No edits yet. The instructions in code run."
                columns={[
                  { label: 'Version' },
                  { label: 'Saved', width: 'minmax(0,2fr)' },
                  { label: 'Tier' },
                  { label: 'Note', width: 'minmax(0,3fr)' },
                  { label: '', width: 'minmax(0,2fr)' }
                ]}
                rows={versions.versions.map((v) => {
                  const fits = v.codeVersion === entry.codeVersion
                  const isActive = v.id === versions.activeId
                  return {
                    key: v.id,
                    cells: [
                      <Link
                        key="n"
                        href={`${here}?v=${v.n}` as Route}
                        className="type-body-strong text-[var(--forest)] underline"
                        aria-label={`Read version ${v.n}`}
                      >
                        {v.n}
                      </Link>,
                      <Two
                        key="s"
                        main={moment(v.at)}
                        sub={`${v.by ?? 'An admin'}${fits ? '' : `, for old code ${v.codeVersion}`}`}
                      />,
                      v.purpose && !entry.tierFixed
                        ? tierWords[v.purpose]
                        : 'Its own',
                      v.note ?? '',
                      isActive ? (
                        <span key="u" className="type-body-strong">
                          {fits ? 'In use' : 'Stopped'}
                        </span>
                      ) : versions.super && fits ? (
                        <ActionButton
                          key="u"
                          action={usePrompt}
                          label="Use this"
                          kind="outline"
                          size="row"
                          spokenLabel={`Use this: version ${v.n}`}
                          fields={{
                            agent: entry.key,
                            codeVersion: entry.codeVersion,
                            version: v.id,
                            shown: inUseId
                          }}
                        />
                      ) : (
                        ''
                      )
                    ]
                  }
                })}
              />
            </div>
          </ActionAnswers>
        </Card>
      ) : null}
    </>
  )
}
