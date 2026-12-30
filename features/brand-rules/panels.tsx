'use client'

import { Check, X } from 'lucide-react'
import { useActionState, useState } from 'react'
import {
  ActionAnswers,
  ActionButton,
  useCardAnswer,
  type ActionResult
} from '@/components/gros/action'
import { Button, buttonClasses } from '@/components/gros/button'
import { Field } from '@/components/gros/input'
import { useHydrated } from '@/components/ui/use-hydrated'
import { cn } from '@/lib/utils'
import { removeRule, saveRule } from './actions'
import { maxRuleLength, type OwnerRule } from './words'

type Kind = OwnerRule['kind']

const quoted = (words: readonly string[]) =>
  words.map((w) => `“${w}”`).join(', ')

/** The one line to write or change a rule; closed until he asks. */
function RuleForm({
  kind,
  rule,
  close
}: {
  kind: Kind
  rule?: OwnerRule
  close: () => void
}) {
  const card = useCardAnswer()
  const hydrated = useHydrated()
  const [request] = useState(() => crypto.randomUUID())
  const [value, setValue] = useState(rule?.rule ?? '')
  const [state, dispatch, pending] = useActionState(
    async (previous: ActionResult, form: FormData) => {
      const result = await saveRule(previous, form)
      if (!result.error) {
        close()
        card?.tell(result)
      }
      return result
    },
    {}
  )
  return (
    <form
      action={dispatch}
      aria-busy={pending}
      className="flex flex-col gap-[var(--space-3)]"
    >
      <input type="hidden" name="request" value={request} />
      <input type="hidden" name="kind" value={kind} />
      {rule ? (
        <>
          <input type="hidden" name="rule" value={rule.id} />
          <input type="hidden" name="revision" value={rule.revision} />
        </>
      ) : null}
      <Field
        label={kind === 'do' ? 'Always' : 'Never'}
        name="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={
          kind === 'do' ? 'Sign every email “Team …”' : 'Say “cheap”'
        }
        required
        minLength={5}
        maxLength={maxRuleLength}
        autoFocus
        onPage
        error={pending ? null : state.error}
      />
      {kind === 'dont' ? (
        <p className="type-caption">Words in “quotes” are blocked.</p>
      ) : null}
      <div className="flex items-center gap-[var(--space-2)]">
        <button
          type="submit"
          disabled={pending || !hydrated}
          aria-busy={pending}
          className={buttonClasses('main', 'row')}
        >
          Save
        </button>
        <Button label="Cancel" kind="quiet" onClick={close} />
      </div>
    </form>
  )
}

function Panel({
  kind,
  rules,
  owner
}: {
  kind: Kind
  rules: readonly OwnerRule[]
  owner: boolean
}) {
  const good = kind === 'do'
  const Icon = good ? Check : X
  const title = good ? 'Do' : 'Don’t'
  /** The rule that is open to change, or `new`. */
  const [open, setOpen] = useState<string | null>(null)
  return (
    <section
      aria-label={title}
      className={cn(
        'flex min-w-0 flex-col gap-[var(--space-4)] rounded-[var(--radius-md)] p-[var(--space-5)]',
        good ? 'bg-[var(--lime-soft)]' : 'bg-[var(--signal-soft)]'
      )}
    >
      <h3
        className={cn(
          'type-label',
          good ? 'text-[var(--forest)]' : 'text-[var(--signal-ink)]'
        )}
      >
        {title}
      </h3>
      {rules.length ? (
        <ul className="flex flex-col gap-[var(--space-3)]">
          {rules.map((r) =>
            open === r.id ? (
              <li key={r.id}>
                <RuleForm kind={kind} rule={r} close={() => setOpen(null)} />
              </li>
            ) : (
              <li
                key={r.id}
                className="flex min-h-[var(--control-sm)] items-start gap-[var(--space-3)]"
              >
                <Icon
                  aria-hidden
                  className={cn(
                    'mt-[13px] size-[18px] shrink-0',
                    good ? 'text-[var(--forest)]' : 'text-[var(--signal-ink)]'
                  )}
                />
                <div className="min-w-0 flex-1 py-[10px]">
                  <p className="type-body-strong break-words">{r.rule}</p>
                  {r.words.length ? (
                    <p className="type-caption break-words">
                      Blocked: {quoted(r.words)}
                    </p>
                  ) : null}
                </div>
                {owner ? (
                  <div className="flex shrink-0 items-start">
                    <Button
                      label="Edit"
                      aria-label={`Edit: ${r.rule}`}
                      kind="quiet"
                      onClick={() => setOpen(r.id)}
                    />
                    <ActionButton
                      action={removeRule}
                      label="Remove"
                      spokenLabel={`Remove: ${r.rule}`}
                      kind="quiet"
                      size="row"
                      fields={{ rule: r.id, revision: String(r.revision) }}
                    />
                  </div>
                ) : null}
              </li>
            )
          )}
        </ul>
      ) : open === 'new' ? null : (
        <p className="type-body">No rules yet</p>
      )}
      {!owner ? null : open === 'new' ? (
        <RuleForm kind={kind} close={() => setOpen(null)} />
      ) : (
        <div>
          <Button
            label={good ? 'Add a do' : 'Add a don’t'}
            kind="outline"
            size="row"
            onClick={() => setOpen('new')}
          />
        </div>
      )}
    </section>
  )
}

/** Brand, Do's and don'ts: the owner's hard rules for every email. */
export function RulePanels({
  rules,
  owner
}: {
  rules: readonly OwnerRule[]
  owner: boolean
}) {
  return (
    <ActionAnswers>
      <div className="grid grid-cols-2 gap-[var(--space-5)] max-md:grid-cols-1">
        {(['do', 'dont'] as const).map((kind) => (
          <Panel
            key={kind}
            kind={kind}
            rules={rules.filter((r) => r.kind === kind)}
            owner={owner}
          />
        ))}
      </div>
    </ActionAnswers>
  )
}
