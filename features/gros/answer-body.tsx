import { NavigationLink as Link } from '@/components/gros/navigation-link'
import type { Route } from 'next'
import { ArrowUpRight, PanelLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { readAnswer, type RichAnswer } from './answer'
import type { BesideItem } from './beside'
import { WorkflowActions } from './workflow-actions'
import { SaveCode } from './save-code'
import { closedHelpWords } from './closed-offer'
import { SaveClosed } from './save-closed'
import { SaveDate } from './save-date'
import { RuleOfferCard } from '@/features/brand-rules/offer-card'
import type { RuleAnswer } from '@/features/brand-rules/words'
import { CampaignChatUi } from '@/features/campaign-workspace/chat-ui'

/** GROS sometimes writes that&#39;s: he reads that's. */
const marks: Record<string, string> = {
  '&#39;': "'",
  '&apos;': "'",
  '&quot;': '"',
  '&amp;': '&'
}
const unescaped = (text: string) =>
  text.replace(/&(?:#39|apos|quot|amp);/g, (mark) => marks[mark]!)

/** Plain React text only: neither stored answers nor Markdown can inject HTML. */
function inline(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) =>
    part.startsWith('**') ? (
      <strong key={i}>{unescaped(part.slice(2, -2))}</strong>
    ) : part.startsWith('`') ? (
      <code
        key={i}
        className="rounded bg-[var(--mist)] px-1 py-0.5 text-[0.9em]"
      >
        {part.slice(1, -1)}
      </code>
    ) : (
      unescaped(part)
    )
  )
}

function DataTable({
  title,
  columns,
  rows
}: {
  title?: string
  columns: string[]
  rows: string[][]
}) {
  return (
    <div className="my-5 min-w-0">
      {title ? <h3 className="mb-3 text-sm font-semibold">{title}</h3> : null}
      <div
        role="region"
        aria-label={title ?? 'Answer table'}
        tabIndex={0}
        className="overflow-x-auto rounded-xl border border-[var(--line)] focus-visible:outline-2 focus-visible:outline-[var(--forest)]"
      >
        <table className="w-full border-collapse text-left text-sm">
          <thead className="bg-[var(--mist)]">
            <tr>
              {columns.map((c, i) => (
                <th
                  scope="col"
                  key={i}
                  className="px-4 py-3 font-semibold whitespace-nowrap"
                >
                  {inline(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-[var(--line)]">
                {r.length > columns.length ? (
                  <td colSpan={columns.length} className="px-4 py-3 align-top">
                    {inline(r.join(' | '))}
                  </td>
                ) : (
                  columns.map((_, j) => (
                    <td key={j} className="px-4 py-3 align-top">
                      {inline(r[j] ?? '—')}
                    </td>
                  ))
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** Pipes in resource names are data, including escaped pipes and code spans. */
function tableCells(line: string) {
  let body = line.trim().replace(/^\|/, '')
  let escapes = 0
  for (let i = body.length - 2; i >= 0 && body[i] === '\\'; i--) escapes++
  if (body.endsWith('|') && escapes % 2 === 0) body = body.slice(0, -1)
  const cells: string[] = []
  let cell = '',
    code = false
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!
    if (c === '\\' && (body[i + 1] === '|' || body[i + 1] === '\\')) {
      cell += body[++i]
    } else if (c === '`') {
      code = !code
      cell += c
    } else if (c === '|' && !code) {
      cells.push(cell.trim())
      cell = ''
    } else cell += c
  }
  cells.push(cell.trim())
  return cells
}

export function MarkdownText({ text }: { text: string }) {
  const lines = text.split('\n')
  const parts: ReactNode[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (!line.trim()) continue
    if (line.startsWith('```')) {
      const code: string[] = []
      while (++i < lines.length && !lines[i]!.startsWith('```'))
        code.push(lines[i]!)
      parts.push(
        <pre
          key={i}
          className="my-4 overflow-x-auto rounded-xl bg-[var(--mist)] p-4 text-sm"
        >
          <code>{code.join('\n')}</code>
        </pre>
      )
    } else if (
      line.includes('|') &&
      /^\s*\|?\s*:?-{3,}/.test(lines[i + 1] ?? '')
    ) {
      const columns = tableCells(line),
        rows: string[][] = []
      i += 2
      while (i < lines.length && lines[i]!.includes('|')) {
        rows.push(tableCells(lines[i]!))
        i++
      }
      i--
      parts.push(<DataTable key={i} columns={columns} rows={rows} />)
    } else if (/^#{1,3} /.test(line)) {
      parts.push(
        <h3 key={i} className="mt-6 mb-3 text-lg font-semibold">
          {inline(line.replace(/^#+ /, ''))}
        </h3>
      )
    } else if (/^[-*] /.test(line)) {
      const items: string[] = [line.slice(2)]
      while (/^[-*] /.test(lines[i + 1] ?? '')) items.push(lines[++i]!.slice(2))
      parts.push(
        <ul key={i} className="my-3 list-disc space-y-2 pl-5">
          {items.map((v, j) => (
            <li key={j}>{inline(v)}</li>
          ))}
        </ul>
      )
    } else if (/^\d+\. /.test(line)) {
      const items = [line.replace(/^\d+\. /, '')]
      while (/^\d+\. /.test(lines[i + 1] ?? ''))
        items.push(lines[++i]!.replace(/^\d+\. /, ''))
      parts.push(
        <ol key={i} className="my-3 list-decimal space-y-2 pl-5">
          {items.map((v, j) => (
            <li key={j}>{inline(v)}</li>
          ))}
        </ol>
      )
    } else {
      parts.push(
        <p key={i} className="my-2 whitespace-pre-wrap">
          {inline(line)}
        </p>
      )
    }
  }
  return <>{parts}</>
}

export function EmailDraft({
  draft
}: {
  draft: NonNullable<RichAnswer['draft']>
}) {
  return (
    <section
      aria-label="Email draft"
      className="text-[15px] leading-7 break-words"
    >
      <h3 className="text-lg font-semibold">{draft.title}</h3>
      <dl className="my-4 space-y-2 text-sm">
        <div>
          <dt className="inline font-medium">Subject: </dt>
          <dd className="inline">{draft.subject}</dd>
        </div>
        <div>
          <dt className="inline font-medium">Preview: </dt>
          <dd className="inline">{draft.preview}</dd>
        </div>
      </dl>
      <div className="border-t border-[var(--line)] pt-3">
        <MarkdownText text={draft.body} />
      </div>
      <p className="mt-4 text-xs text-[var(--stone)]">
        Ask for changes to refine this draft. It has not been sent to Klaviyo.
      </p>
    </section>
  )
}

export function AnswerBody({
  body,
  chat,
  owner = false,
  canApprove = false,
  onReply,
  replyDisabled = false,
  renderArtifact,
  ruleAnswers,
  beside
}: {
  body: string
  chat?: string
  owner?: boolean
  /** PLAN-APPROVE-001: this is the newest plan of its chat. */
  canApprove?: boolean
  onReply?: (text: string) => void
  replyDisabled?: boolean
  renderArtifact?: (id: string) => ReactNode
  /** What the owner said to the rules offered in this conversation. */
  ruleAnswers?: Record<string, RuleAnswer>
  /** CHAT-ROOM-001: this opens left of the chat, so only its line is here. */
  beside?: { item: BesideItem; shown: boolean; onOpen: () => void }
}) {
  const answer = readAnswer(body)
  if (!answer)
    return (
      <div className="min-w-0 text-[15px] leading-7 break-words">
        <MarkdownText text={body} />
      </div>
    )
  return (
    <div className="min-w-0 text-[15px] leading-7 break-words">
      {renderArtifact
        ? answer.artifacts?.map((w) => (
            <div key={w.id}>{renderArtifact(w.id)}</div>
          ))
        : null}
      {answer.blocks.map((block, index) => {
        switch (block.type) {
          case 'text':
            return <MarkdownText key={index} text={block.text} />
          case 'metrics':
            return (
              <dl
                key={index}
                className="my-6 grid grid-cols-2 gap-6 sm:grid-cols-3"
              >
                {block.items.map((item, i) => (
                  <div key={i}>
                    <dt className="text-xs text-[var(--stone)]">
                      {item.label}
                    </dt>
                    <dd className="mt-1 text-3xl font-medium tracking-tight tabular-nums">
                      {item.value}
                    </dd>
                    {item.note ? (
                      <dd className="mt-1 text-xs text-[var(--stone)]">
                        {item.note}
                      </dd>
                    ) : null}
                  </div>
                ))}
              </dl>
            )
          case 'table':
            return <DataTable key={index} {...block} />
          case 'bars': {
            const max = Math.max(...block.items.map((i) => i.value), 1)
            return (
              <figure key={index} className="my-6">
                <figcaption className="mb-4 text-sm font-semibold">
                  {block.title}
                </figcaption>
                <ul className="space-y-3">
                  {block.items.map((item, i) => (
                    <li
                      key={i}
                      className="grid grid-cols-[minmax(80px,1fr)_2fr_auto] items-center gap-3 text-xs"
                    >
                      <span className="truncate" title={item.label}>
                        {item.label}
                      </span>
                      <span
                        aria-hidden
                        className="h-2.5 overflow-hidden rounded-full bg-[var(--mist)]"
                      >
                        <span
                          className="block h-full rounded-full bg-[var(--forest)]"
                          style={{ width: `${(item.value / max) * 100}%` }}
                        />
                      </span>
                      <span className="tabular-nums">
                        {item.value.toLocaleString()} {block.unit}
                      </span>
                    </li>
                  ))}
                </ul>
              </figure>
            )
          }
          case 'steps':
            return (
              <figure key={index} className="my-6">
                <figcaption className="mb-4 text-sm font-semibold">
                  {block.title}
                </figcaption>
                <ol className="space-y-0">
                  {block.items.map((item, i) => (
                    <li key={i} className="relative flex gap-4 pb-5 last:pb-0">
                      <span
                        aria-hidden
                        className="mt-1.5 size-2.5 shrink-0 rounded-full bg-[var(--forest)]"
                      />
                      {i < block.items.length - 1 ? (
                        <span
                          aria-hidden
                          className="absolute top-5 bottom-0 left-1 w-px bg-[var(--line)]"
                        />
                      ) : null}
                      <div>
                        <p className="text-sm font-medium">{item.label}</p>
                        <p className="text-sm text-[var(--stone)]">
                          {item.detail}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </figure>
            )
          case 'links':
            return (
              <div key={index} className="my-4 flex flex-wrap gap-3">
                {block.items.map((item, i) => (
                  <Link
                    key={i}
                    href={item.href as Route}
                    className="inline-flex items-center gap-2 rounded-lg border border-[var(--line)] px-3 py-2 text-sm font-medium hover:bg-[var(--mist)]"
                  >
                    {item.label}
                    <ArrowUpRight size={15} aria-hidden />
                  </Link>
                ))}
              </div>
            )
        }
      })}
      {onReply && answer.campaignUi && beside?.item.kind !== 'plan' ? (
        <CampaignChatUi
          ui={answer.campaignUi}
          chat={owner && canApprove ? chat : undefined}
          approved={!!answer.approved}
          reply={onReply}
          disabled={replyDisabled}
        />
      ) : null}
      {answer.draft && beside?.item.kind !== 'draft' ? (
        <div className="my-6 rounded-xl border border-[var(--line)] p-5">
          <EmailDraft draft={answer.draft} />
        </div>
      ) : null}
      {beside ? (
        <button
          type="button"
          aria-pressed={beside.shown}
          onClick={beside.onOpen}
          className="my-4 flex w-full items-center gap-3 rounded-xl bg-[var(--mist)] px-4 py-3 text-left hover:bg-[var(--lime-soft)] focus-visible:outline-2 focus-visible:outline-[var(--forest)] aria-pressed:bg-[var(--lime-soft)]"
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">
              {beside.item.title}
            </span>
            <span className="block text-xs text-[var(--stone)]">
              {beside.item.label}
            </span>
          </span>
          <PanelLeft size={18} aria-hidden className="shrink-0" />
        </button>
      ) : null}
      {answer.actions?.length ? (
        <WorkflowActions actions={answer.actions} chat={chat} owner={owner} />
      ) : null}
      {owner && answer.code ? <SaveCode offer={answer.code} /> : null}
      {owner && answer.event ? <SaveDate offer={answer.event} /> : null}
      {owner && answer.closed ? <SaveClosed offer={answer.closed} /> : null}
      {owner && answer.closedHelp ? (
        <p className="my-5 text-sm">{closedHelpWords}</p>
      ) : null}
      {owner && answer.rule ? (
        <div className="my-5">
          <RuleOfferCard
            offer={answer.rule}
            answered={ruleAnswers?.[answer.rule.id]}
          />
        </div>
      ) : null}
      {(beside?.item.kind === 'saved' ? [] : answer.artifacts)?.map((work) => (
        <section
          key={work.id}
          aria-label={`Saved ${work.kind}`}
          className="my-6 space-y-3 border-l-2 border-[var(--forest)] pl-5"
        >
          <h3 className="font-semibold">{work.title}</h3>
          <p className="text-sm text-[var(--stone)]">
            Saved {work.kind} · Open to edit, refine or review draft creation
          </p>
          <Link
            href={`/gros/work/${work.id}` as Route}
            className="inline-flex items-center gap-2 font-medium text-[var(--forest)]"
          >
            Open saved work <ArrowUpRight size={16} aria-hidden />
          </Link>
        </section>
      ))}
      {answer.work?.length ? (
        <details className="mt-5 text-xs text-[var(--stone)]">
          <summary className="cursor-pointer">Sources</summary>
          <ul className="mt-3 space-y-2">
            {answer.work.map((step, i) => (
              <li key={i}>
                <span className="font-medium">{step.label}</span> ·{' '}
                {step.detail}
              </li>
            ))}
          </ul>
          <p className="mt-3">{answer.source}</p>
        </details>
      ) : null}
      {/* Without a source to name there is nothing to say about it. */}
      {!answer.work?.length &&
      !/^Based on this conversation/.test(answer.source) ? (
        <p className="mt-5 text-xs leading-5 text-[var(--stone)]">
          {answer.source}
        </p>
      ) : null}
    </div>
  )
}
