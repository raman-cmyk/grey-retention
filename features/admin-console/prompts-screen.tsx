import type { Route } from 'next'
import { ActionAnswers, ActionButton } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { Card, Tile } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { SelectField, TextAreaField } from '@/features/admin/fields'
import { savePrompt, usePrompt } from './actions'
import { dollars } from './ai-screen'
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

/** The agents list with tiers, instructions in use, and 30 days of runs. */
export function PromptsScreen({
  tiers,
  entries,
  stages,
  prompts,
  usage
}: {
  tiers: TierModel[]
  entries: AgentEntry[]
  stages: AgentStage[]
  prompts: Prompts | null
  usage: AiUsage | null
}) {
  if (!prompts) return <NotOpened what="Prompts" href="/admin/prompts" />
  const active = new Map(prompts.active.map((a) => [a.agent, a]))
  const runs = new Map<string, AgentUse>(
    (usage?.byAgent ?? []).map((a) => [a.agent, a])
  )
  const edited = entries.filter((e) => inUse(e, active.get(e.key)).edit).length
  return (
    <>
      <Card label="Agents">
        <div className="flex flex-col gap-[var(--space-6)]">
          <div className="flex flex-col gap-[var(--space-1)]">
            <h2 className="type-heading">Agents</h2>
            <p className="type-body text-[var(--stone)]">
              {entries.length} agents, {edited} on edited instructions. Runs and
              cost are the last 30 days, all stores.
              {prompts.super
                ? ''
                : ' Only a super admin can change instructions.'}
            </p>
          </div>
          {stages.map((stage) => (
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
                  { label: 'Runs' },
                  { label: 'Cost' },
                  { label: '', width: '96px' }
                ]}
                rows={entries
                  .filter((e) => e.stage === stage)
                  .map((e) => {
                    const a = active.get(e.key)
                    const tier = inUse(e, a).tier
                    const r =
                      e.locked && e.instructions ? null : runs.get(e.key)
                    const shared = e.locked && e.instructions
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
                        shared ? 'With critic' : String(r?.runs ?? 0),
                        shared ? '' : dollars(r?.costMicro ?? 0),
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
      <ModelsCard tiers={tiers} />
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
  shown
}: {
  entry: AgentEntry
  versions: PromptVersions | null
  tiers: TierModel[]
  use: AgentUse | null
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
              label="All agents"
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
                entry.locked && entry.instructions
                  ? 'With Design critic'
                  : `${use?.runs ?? 0} runs, ${dollars(use?.costMicro ?? 0)}`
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
                      : 'The do’s and don’ts GROS learned, and the brand’s facts, are added after these for each run.'}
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
                      fields={{ agent: entry.key, version: '', shown: inUseId }}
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
                <ClosedForm label="Edit instructions">
                  <ActionButton
                    action={savePrompt}
                    label="Save and use"
                    fields={{ agent: entry.key }}
                  >
                    <TextAreaField
                      label="Instructions"
                      name="instructions"
                      rows={18}
                      minLength={20}
                      maxLength={40000}
                      defaultValue={running}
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
